alter table public.project_submissions
  add column drive_url text,
  drop constraint project_submissions_has_evidence,
  add constraint project_submissions_has_evidence check (
    repo_url is not null or object_path is not null or drive_url is not null or (stage = 'round_one' and demo_url is not null)
  );

create or replace function public.save_project_submission(p_team uuid,p_stage text,p_request uuid,p_project jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare settings public.round_settings; target public.teams; previous public.project_submissions; revision public.project_submissions;
begin
  select * into target from public.teams where id=p_team and access_hash is not null for update;
  if not found then return jsonb_build_object('result','missing'); end if;
  select * into revision from public.project_submissions where team_id=p_team and stage=p_stage and request_id=p_request;
  if found then return jsonb_build_object('result','saved','submission',to_jsonb(revision)-'object_path'); end if;
  select * into settings from public.round_settings where singleton;
  if p_stage='round_one' then
    if statement_timestamp() < settings.problems_open_at or statement_timestamp() >= settings.round_one_closes_at then
      return jsonb_build_object('result','submissions_closed');
    end if;
  elsif p_stage='final' then
    if target.payment_status <> 'approved' or settings.final_opens_at is null or settings.final_closes_at is null
      or statement_timestamp() < settings.final_opens_at or statement_timestamp() >= settings.final_closes_at then
      return jsonb_build_object('result','submissions_closed');
    end if;
  else return jsonb_build_object('result','invalid_stage');
  end if;
  select * into previous from public.project_submissions where team_id=p_team and stage=p_stage order by version desc limit 1;
  if p_project->>'repoUrl' is null and p_project->>'objectPath' is null and previous.object_path is null and p_project->>'driveUrl' is null and (p_stage <> 'round_one' or p_project->>'demoUrl' is null) then
    return jsonb_build_object('result','missing_project');
  end if;
  insert into public.project_submissions (team_id,stage,version,request_id,title,repo_url,demo_url,drive_url,object_path,file_name)
  values (p_team,p_stage,coalesce(previous.version,0)+1,p_request,p_project->>'title',p_project->>'repoUrl',p_project->>'demoUrl',p_project->>'driveUrl',
    case when p_project->>'driveUrl' is null and (p_stage <> 'round_one' or p_project->>'demoUrl' is null) then coalesce(p_project->>'objectPath',previous.object_path) end,
    case when p_project->>'driveUrl' is null and (p_stage <> 'round_one' or p_project->>'demoUrl' is null) then coalesce(p_project->>'fileName',previous.file_name) end)
  returning * into revision;
  insert into public.email_jobs (team_id,kind,submission_id) values (p_team,'submission_received',revision.id);
  return jsonb_build_object('result','saved','submission',to_jsonb(revision)-'object_path');
end;
$$;

create or replace function public.submit_invited_payment(p_team uuid,p_pass_hash text,p_reference text,
  p_paid_at timestamptz,p_bank text,p_path text,p_amount integer) returns text
language plpgsql set search_path = '' as $$
declare target public.teams; job_kind text; initial_payment boolean; reference_key text;
begin
  -- Invitation release and receipt submission must agree on reserved seats.
  perform 1 from public.round_settings where singleton for update;
  select * into target from public.teams where id=p_team and access_hash is not null for update;
  if not found or target.payment_deadline is null or target.payment_deadline <= statement_timestamp()
    or not coalesce(
      (target.payment_wave='primary' and target.result_status='selected') or
      (target.payment_wave='backup' and target.result_status='waitlisted'), false
    ) then return 'payment_closed'; end if;
  if target.payment_status not in ('not_due','needs_correction') then return 'not_accepting_payment'; end if;
  if (select count(*) from public.payment_proofs where team_id=p_team) >= 4 then return 'revision_limit'; end if;
  job_kind := case target.payment_wave when 'primary' then 'round_selected' else 'backup_invited' end;
  if not exists(select 1 from public.email_jobs where team_id=p_team and kind=job_kind and sent_at is not null) then
    return 'invitation_not_sent';
  end if;
  if target.expected_amount_paise is distinct from p_amount then return 'incorrect_amount'; end if;
  if p_paid_at >= target.payment_deadline then return 'payment_after_deadline'; end if;
  if nullif(btrim(p_bank),'') is null then return 'sender_bank_required'; end if;
  reference_key := upper(btrim(p_reference));
  if reference_key is null or reference_key !~ '^[A-Z0-9-]{6,40}$' then return 'invalid_reference'; end if;
  if exists(
    select 1 from public.payment_reviews review
    join public.payment_proofs proof on proof.id=review.proof_id
    where review.team_id=p_team and review.released_utr and upper(btrim(proof.reference))=reference_key
  ) then return 'released_reference'; end if;
  insert into public.payment_utr_claims as claim (reference, team_id)
    values (reference_key, p_team)
  on conflict (reference) do update set team_id=excluded.team_id
    where claim.team_id=excluded.team_id;
  if not found then return 'duplicate_reference'; end if;
  initial_payment := target.payment_status='not_due';
  insert into public.payment_proofs (team_id,reference,paid_at,bank_name,object_path,amount_paise,revision)
    select p_team,reference_key,p_paid_at,btrim(p_bank),p_path,p_amount,coalesce(max(revision),0)+1
    from public.payment_proofs where team_id=p_team;
  update public.teams set payment_status='pending',pass_hash=p_pass_hash where id=p_team;
  if initial_payment then insert into public.email_jobs (team_id,kind) values (p_team,'received'); end if;
  return 'pending';
end;
$$;
