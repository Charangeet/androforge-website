alter table public.email_jobs
  drop constraint email_jobs_kind_check,
  add constraint email_jobs_kind_check check (kind in (
    'received','approved','correction','round_registered','round_selected','round_waitlisted',
    'round_not_selected','backup_invited','final_confirmation','submission_received','team_code_reset','final_winner'
  ));

create table public.final_result_publication (
  singleton boolean primary key default true check (singleton),
  revision uuid not null unique,
  fingerprint text not null,
  tie_reason text,
  approved_by uuid not null references public.staff,
  approved_at timestamptz not null default now(),
  published_by uuid references public.staff,
  published_at timestamptz
);

create table public.final_results (
  team_id uuid primary key references public.teams,
  name text not null,
  track text,
  project text not null,
  rank integer not null unique check (rank > 0),
  score numeric(5,2) not null check (score between 0 and 100),
  overall_place integer unique check (overall_place between 1 and 3),
  track_winner boolean not null
);

alter table public.final_result_publication enable row level security;
alter table public.final_results enable row level security;
revoke all on public.final_result_publication, public.final_results from public, anon, authenticated;
grant select, insert, update, delete on public.final_result_publication, public.final_results to service_role;

create function public.final_result_candidates()
returns table(team_id uuid, reference text, name text, track text, submission_id uuid, project text,
  assigned integer, finalized integer, score numeric)
language sql stable set search_path = '' as $$
  select t.id, t.reference_id, t.name,
    case t.track
      when 'Artificial Intelligence and Productivity' then 'AI/ML & Intelligent Systems'
      when 'Healthcare and Well-Being' then 'Healthcare & MedTech'
      when 'Cybersecurity and Digital Safety' then 'Cybersecurity & Digital Forensics'
      when 'Smart Cities and Sustainability' then 'Smart Cities, IoT & Automation'
      when 'Web3 and Blockchain' then 'FinTech, Fraud Intelligence & Quantitative Systems'
      else t.track
    end,
    s.id, s.title, count(a.judge_id)::integer, count(e.weighted_score)::integer, round(avg(e.weighted_score), 2)
  from public.teams t
  join lateral (
    select id, title from public.project_submissions
    where team_id = t.id and stage = 'final' order by version desc limit 1
  ) s on true
  left join public.judge_assignments a on a.team_id = t.id and a.stage = 'final'
  left join public.judge_evaluations e on (e.judge_id, e.team_id, e.stage) = (a.judge_id, a.team_id, a.stage)
    and e.submission_id = s.id and e.finalized_at is not null
  where t.payment_status = 'approved' and t.access_hash is not null
  group by t.id, s.id, s.title;
$$;

create function public.final_results_review() returns jsonb
language sql stable set search_path = '' as $$
  with candidates as (
    select coalesce(jsonb_agg(to_jsonb(c) order by c.score desc nulls last, c.team_id), '[]'::jsonb) as rows
    from public.final_result_candidates() c
  ), review as (
    select rows, md5(rows::text) as fingerprint,
      case
        when not exists (select 1 from public.round_settings where singleton and final_closes_at <= statement_timestamp())
          then 'submissions_open'
        when not exists (select 1 from public.judging_rounds where stage = 'final' and closes_at <= statement_timestamp())
          then 'judging_open'
        when jsonb_array_length(rows) = 0 then 'no_final_submissions'
        when exists (select 1 from jsonb_to_recordset(rows) as c(assigned integer, finalized integer)
          where assigned = 0 or finalized <> assigned) then 'judging_incomplete'
      end as blocker
    from candidates
  )
  select jsonb_build_object('candidates', r.rows, 'fingerprint', r.fingerprint, 'blocker', r.blocker,
    'approval', (
      select jsonb_build_object('revision', p.revision, 'approved_at', p.approved_at, 'published_at', p.published_at,
        'tie_reason', p.tie_reason, 'current', p.fingerprint = r.fingerprint and r.blocker is null,
        'results', (select jsonb_agg(to_jsonb(f) order by f.rank) from public.final_results f),
        'emails_queued', (select count(*) from public.email_jobs where kind = 'final_winner' and sent_at is null),
        'emails_sent', (select count(*) from public.email_jobs where kind = 'final_winner' and sent_at is not null))
      from public.final_result_publication p where p.singleton
    ))
  from review r;
$$;

create function public.save_final_results(p_admin uuid, p_fingerprint text, p_ranked uuid[],
  p_overall_count integer, p_track_awards boolean, p_tie_reason text, p_publish_revision uuid) returns text
language plpgsql set search_path = '' as $$
declare
  publication public.final_result_publication;
  review jsonb;
  candidate_count integer;
  has_ties boolean;
begin
  if not exists (select 1 from public.staff where user_id = p_admin and role = 'admin') then return 'admin_required'; end if;

  -- Serialize approvals with publication and with changes to final judging assignments and inputs.
  perform pg_advisory_xact_lock(hashtext('andropedia-judging:final'));
  select * into publication from public.final_result_publication where singleton for update;
  if publication.published_at is not null then
    if p_publish_revision = publication.revision then return 'published'; end if;
    return 'already_published';
  end if;
  perform 1 from public.round_settings where singleton for share;
  lock table public.teams, public.project_submissions, public.judge_evaluations in share mode;
  review := public.final_results_review();
  if review->>'blocker' is not null then return review->>'blocker'; end if;

  if p_publish_revision is not null then
    if publication.revision is distinct from p_publish_revision or publication.fingerprint is distinct from review->>'fingerprint' then
      return 'review_changed';
    end if;
    update public.final_result_publication set published_by = p_admin, published_at = now() where singleton;
    insert into public.email_jobs (team_id, kind)
      select team_id, 'final_winner' from public.final_results where overall_place is not null or track_winner
      on conflict do nothing;
    return 'published';
  end if;

  if p_fingerprint is distinct from review->>'fingerprint' then return 'review_changed'; end if;
  candidate_count := jsonb_array_length(review->'candidates');
  if p_ranked is null or cardinality(p_ranked) <> candidate_count or (select count(distinct id) from unnest(p_ranked) id) <> candidate_count
    or exists (select 1 from public.final_result_candidates() c where not (c.team_id = any(p_ranked))) then
    return 'rank_every_team_once';
  end if;
  if p_overall_count is null or p_overall_count not between 1 and least(3, candidate_count) or p_track_awards is null then
    return 'invalid_awards';
  end if;

  if exists (
    select 1 from (
      select c.score, lag(c.score) over (order by r.position) as previous
      from unnest(p_ranked) with ordinality r(team_id, position) join public.final_result_candidates() c using (team_id)
    ) ranked where score > previous
  ) then return 'scores_out_of_order'; end if;

  select exists (select 1 from public.final_result_candidates() group by score having count(*) > 1) into has_ties;
  p_tie_reason := nullif(btrim(p_tie_reason), '');
  if has_ties and (p_tie_reason is null or length(p_tie_reason) > 1000) then return 'tie_reason_required'; end if;

  delete from public.final_results;
  insert into public.final_results (team_id, name, track, project, rank, score, overall_place, track_winner)
    select c.team_id, c.name, c.track, c.project, r.position, c.score,
      case when r.position <= p_overall_count then r.position end,
      p_track_awards and c.track is not null and row_number() over (partition by c.track order by r.position) = 1
    from unnest(p_ranked) with ordinality r(team_id, position) join public.final_result_candidates() c using (team_id);

  insert into public.final_result_publication (singleton, revision, fingerprint, tie_reason, approved_by, approved_at)
    values (true, gen_random_uuid(), p_fingerprint, case when has_ties then p_tie_reason end, p_admin, now())
    on conflict (singleton) do update set revision = excluded.revision, fingerprint = excluded.fingerprint,
      tie_reason = excluded.tie_reason, approved_by = excluded.approved_by, approved_at = excluded.approved_at;
  return 'approved';
end;
$$;

create function public.published_final_result(p_team uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('published_at', p.published_at, 'result', (
    select jsonb_build_object('project', f.project, 'track', f.track, 'rank', f.rank, 'score', f.score,
      'overall_place', f.overall_place, 'track_winner', f.track_winner)
    from public.final_results f where f.team_id = p_team
  )) from public.final_result_publication p where p.singleton and p.published_at is not null;
$$;

create function public.published_final_winners() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('published_at', p.published_at, 'winners', (
    select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'track', f.track, 'project', f.project,
      'overall_place', f.overall_place, 'track_winner', f.track_winner) order by f.rank), '[]'::jsonb)
    from public.final_results f where f.overall_place is not null or f.track_winner
  )) from public.final_result_publication p where p.singleton and p.published_at is not null;
$$;

alter table public.judging_audit drop constraint judging_audit_action_check,
  add constraint judging_audit_action_check check (action in (
    'rubric_configured', 'judge_assigned', 'score_finalized', 'score_reopened', 'window_extended'
  ));

create function public.extend_final_judging(p_admin uuid, p_closes timestamptz, p_reason text) returns text
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.staff where user_id = p_admin and role = 'admin') then return 'admin_required'; end if;
  perform pg_advisory_xact_lock(hashtext('andropedia-judging:final'));
  if exists (select 1 from public.final_result_publication where published_at is not null) then return 'already_published'; end if;
  if nullif(btrim(p_reason), '') is null or length(p_reason) > 500 then return 'reason_required'; end if;
  update public.judging_rounds set closes_at = p_closes
    where stage = 'final' and p_closes > greatest(closes_at, statement_timestamp());
  if not found then return 'invalid_judging_close'; end if;
  delete from public.final_result_publication where singleton;
  delete from public.final_results;
  insert into public.judging_audit(actor, stage, action, note)
    values (p_admin, 'final', 'window_extended', btrim(p_reason) || ' [New close: ' || to_char(p_closes at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC]');
  return 'extended';
end;
$$;

revoke execute on function public.final_result_candidates(), public.final_results_review(),
  public.save_final_results(uuid,text,uuid[],integer,boolean,text,uuid), public.published_final_result(uuid),
  public.published_final_winners(), public.extend_final_judging(uuid,timestamptz,text) from public, anon, authenticated;
grant execute on function public.final_result_candidates(), public.final_results_review(),
  public.save_final_results(uuid,text,uuid[],integer,boolean,text,uuid), public.published_final_result(uuid),
  public.published_final_winners(), public.extend_final_judging(uuid,timestamptz,text) to service_role;
