alter table public.email_jobs
  add column lease uuid,
  add column lease_until timestamptz,
  add column failed_at timestamptz;

create table public.email_send_budget (
  id bigint generated always as identity primary key,
  claimed_at timestamptz not null default clock_timestamp(),
  used integer not null check (used > 0)
);
alter table public.email_send_budget enable row level security;
revoke all on public.email_send_budget from public, anon, authenticated;

create function public.email_budget_remaining(p_channel text) returns integer
language plpgsql security definer set search_path = '' as $$
declare used_today integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(2712027);
  delete from public.email_send_budget where claimed_at <= clock_timestamp() - interval '24 hours';
  select coalesce(sum(used),0) into used_today from public.email_send_budget;
  return greatest(0, (case when p_channel='announcement' then 220 else 280 end)-used_today);
end;
$$;

create function public.claim_regular_emails(p_lease uuid, p_team uuid default null) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare allowance integer; claimed uuid[];
begin
  allowance := public.email_budget_remaining('regular');
  update public.email_jobs set failed_at=clock_timestamp(), lease=null, lease_until=null
  where sent_at is null and cancelled_at is null and failed_at is null and attempts >= 5
    and (lease_until is null or lease_until <= clock_timestamp());
  with next_batch as (
    select id from public.email_jobs
    where sent_at is null and cancelled_at is null and failed_at is null and next_attempt_at <= now()
      and (lease_until is null or lease_until <= clock_timestamp())
      and (p_team is null or team_id=p_team)
    order by next_attempt_at, created_at, id limit least(10,allowance) for update skip locked
  ), jobs as (
    update public.email_jobs j set lease=p_lease, lease_until=clock_timestamp()+interval '3 minutes'
    from next_batch b where j.id=b.id returning j.id
  )
  select coalesce(array_agg(id),array[]::uuid[]) into claimed from jobs;
  if cardinality(claimed) > 0 then
    insert into public.email_send_budget (used) values (cardinality(claimed));
  end if;
  return claimed;
end;
$$;

revoke all on function public.email_budget_remaining(text), public.claim_regular_emails(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_regular_emails(uuid, uuid) to service_role;

create or replace function public.claim_announcement_emails()
returns table (id uuid, lease uuid, recipient text, title text, body text)
language plpgsql security definer set search_path = ''
as $$
declare allowance integer; claimed_count integer;
begin
  allowance := public.email_budget_remaining('announcement');
  return query
  with expired as (
    update public.announcement_emails e
    set state = 'failed', last_error = 'Delivery could not be confirmed within the retry window',
      lease = null, lease_until = null
    where e.state = 'pending' and first_attempt_at <= now() - interval '25 minutes'
      and (e.lease_until is null or e.lease_until <= now())
  ), next_batch as (
    select e.id from public.announcement_emails e
    where e.state = 'pending' and e.next_attempt_at <= now()
      and (e.lease_until is null or e.lease_until <= now())
      and (e.first_attempt_at is null or e.first_attempt_at > now() - interval '25 minutes')
    order by e.next_attempt_at, e.id limit least(20,allowance) for update skip locked
  ), claimed as (
    update public.announcement_emails e
    set lease = gen_random_uuid(), lease_until = now() + interval '1 minute',
      attempts = e.attempts + 1, first_attempt_at = coalesce(e.first_attempt_at, now())
    from next_batch where e.id = next_batch.id
    returning e.id, e.lease, e.recipient, e.announcement_id
  )
  select c.id, c.lease, c.recipient, a.title, a.body
  from claimed c join public.announcements a on a.id = c.announcement_id;
  get diagnostics claimed_count = row_count;
  if claimed_count > 0 then
    insert into public.email_send_budget (used) values (claimed_count);
  end if;
end;
$$;
