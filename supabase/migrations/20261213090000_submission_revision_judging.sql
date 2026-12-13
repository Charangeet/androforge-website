-- Allow a fresh evaluation when a team replaces a submission and count only current scores.
create or replace function public.record_evaluation(p_judge uuid,p_team uuid,p_stage text,p_submission uuid,p_scores jsonb,p_remarks text,p_finalize boolean)
returns text language plpgsql set search_path = '' as $$
declare settings public.judging_rounds; score numeric; entered integer; expected integer; submission uuid;
begin
  if not exists(select 1 from public.judge_assignments where judge_id=p_judge and team_id=p_team and stage=p_stage) then return 'not_assigned'; end if;
  select * into settings from public.judging_rounds where stage=p_stage;
  if statement_timestamp()<settings.opens_at or statement_timestamp()>=settings.closes_at then return 'judging_closed'; end if;
  perform 1 from public.teams where id=p_team for update;
  select id into submission from public.project_submissions where team_id=p_team and stage=p_stage order by version desc limit 1;
  if not found then return 'missing_project'; end if;
  if submission is distinct from p_submission then return 'submission_updated'; end if;
  if jsonb_typeof(p_scores)<>'object' or exists(select 1 from jsonb_each(p_scores) item where
    case when jsonb_typeof(item.value)='number' then (item.value::text)::numeric not between 0 and 10 else true end or
    not exists(select 1 from jsonb_array_elements(settings.rubric) c where c->>'name'=item.key)) then return 'invalid_scores'; end if;
  select count(*),sum((p_scores->>(c->>'name'))::numeric * (c->>'weight')::numeric / 10)
    into entered,score from jsonb_array_elements(settings.rubric) c where p_scores ? (c->>'name');
  expected := jsonb_array_length(settings.rubric);
  if p_finalize and entered<>expected then return 'complete_all_scores'; end if;
  insert into public.judge_evaluations(judge_id,team_id,stage,submission_id,scores,remarks,weighted_score,finalized_at)
  values(p_judge,p_team,p_stage,submission,p_scores,p_remarks,case when p_finalize then score end,case when p_finalize then now() end)
  on conflict(judge_id,team_id,stage) do update set scores=excluded.scores,remarks=excluded.remarks,
    submission_id=excluded.submission_id,weighted_score=excluded.weighted_score,finalized_at=excluded.finalized_at,updated_at=now()
    where judge_evaluations.finalized_at is null or judge_evaluations.submission_id <> excluded.submission_id;
  if not found then return 'already_finalized'; end if;
  if p_finalize then
    insert into public.judging_audit(actor,team_id,stage,action) values(p_judge,p_team,p_stage,'score_finalized');
    return 'finalized';
  end if;
  return 'saved';
end;
$$;

create or replace function public.judging_overview(p_stage text)
returns table(team_id uuid,name text,assigned bigint,finalized bigint,average numeric)
language sql stable set search_path = '' as $$
  select t.id,t.name,count(*),count(e.finalized_at),round(avg(e.weighted_score) filter (where e.finalized_at is not null),2)
  from public.judge_assignments a join public.teams t on t.id=a.team_id
  left join lateral (
    select id from public.project_submissions s
    where s.team_id = t.id and s.stage = a.stage order by s.version desc limit 1
  ) latest on true
  left join public.judge_evaluations e on (e.judge_id,e.team_id,e.stage)=(a.judge_id,a.team_id,a.stage)
    and e.submission_id = latest.id
  where a.stage=p_stage group by t.id,t.name
  order by t.id;
$$;
