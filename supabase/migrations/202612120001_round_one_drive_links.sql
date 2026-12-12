-- Round 1 uses demo_url for its Drive presentation. Final projects use it for the demo link.
alter table public.project_submissions
  drop constraint project_submissions_check,
  add constraint project_submissions_has_evidence check (
    repo_url is not null or object_path is not null or (stage = 'round_one' and demo_url is not null)
  );

create or replace function public.register_round_one(p_id uuid, p_status uuid, p_access_hash text, p_team jsonb, p_project jsonb)
returns text language plpgsql set search_path = '' as $$
declare settings public.round_settings; timestamp_now timestamptz := statement_timestamp(); project_id uuid;
begin
  if exists(select 1 from public.teams where id=p_id and status_token=p_status and access_hash=p_access_hash) then return 'received'; end if;
  select * into settings from public.round_settings where singleton;
  if (timestamp_now < settings.registration_opens_at and not coalesce(timestamp_now < settings.registration_test_until, false)) or timestamp_now >= settings.round_one_closes_at then return 'registration_closed'; end if;
  if p_project is not null and timestamp_now < settings.problems_open_at then return 'submissions_not_open'; end if;
  if jsonb_array_length(p_team->'members') is distinct from 4 or
    (select count(distinct lower(regexp_replace(btrim(value->>'college'),'[[:space:]]+',' ','g')))
      from jsonb_array_elements(p_team->'members')) <> 1 then return 'invalid_roster'; end if;

  insert into public.teams (id,status_token,access_hash,name,captain_email,college,track,payment_status,consent_version,consented_at)
  values (p_id,p_status,p_access_hash,p_team->>'name',p_team->'members'->0->>'email',
    p_team->'members'->0->>'college',p_team->>'track','not_due',p_team->>'consentVersion',now())
  on conflict (id) do nothing;
  if not found then
    if exists(select 1 from public.teams where id=p_id and status_token=p_status and access_hash=p_access_hash) then return 'received'; end if;
    return 'submission_conflict';
  end if;
  insert into public.participants (team_id,position,name,email,phone,college,academic_year)
  select p_id, position, value->>'name',value->>'email',value->>'phone',value->>'college',value->>'academicYear'
  from jsonb_array_elements(p_team->'members') with ordinality as member(value, position);
  insert into public.email_jobs (team_id,kind) values (p_id,'round_registered');
  if p_project is not null then
    insert into public.project_submissions (team_id,stage,version,request_id,title,repo_url,demo_url,object_path,file_name)
    values (p_id,'round_one',1,p_id,p_project->>'title',p_project->>'repoUrl',p_project->>'demoUrl',p_project->>'objectPath',p_project->>'fileName')
    returning id into project_id;
    insert into public.email_jobs (team_id,kind,submission_id,created_at)
    values (p_id,'submission_received',project_id,clock_timestamp());
  end if;
  return 'received';
end;
$$;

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
  if p_project->>'repoUrl' is null and p_project->>'objectPath' is null and previous.object_path is null and (p_stage <> 'round_one' or p_project->>'demoUrl' is null) then
    return jsonb_build_object('result','missing_project');
  end if;
  insert into public.project_submissions (team_id,stage,version,request_id,title,repo_url,demo_url,object_path,file_name)
  values (p_team,p_stage,coalesce(previous.version,0)+1,p_request,p_project->>'title',p_project->>'repoUrl',p_project->>'demoUrl',
    case when p_stage <> 'round_one' or p_project->>'demoUrl' is null then coalesce(p_project->>'objectPath',previous.object_path) end,
    case when p_stage <> 'round_one' or p_project->>'demoUrl' is null then coalesce(p_project->>'fileName',previous.file_name) end)
  returning * into revision;
  insert into public.email_jobs (team_id,kind,submission_id) values (p_team,'submission_received',revision.id);
  return jsonb_build_object('result','saved','submission',to_jsonb(revision)-'object_path');
end;
$$;
