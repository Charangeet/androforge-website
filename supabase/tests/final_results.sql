-- Verify a complete approval and publication transaction using disposable finalists.
begin;

do $$
declare
  admin_id uuid := gen_random_uuid();
  judge_id uuid := gen_random_uuid();
  alpha uuid := gen_random_uuid();
  beta uuid := gen_random_uuid();
  gamma uuid := gen_random_uuid();
  unpaid uuid := gen_random_uuid();
  review jsonb;
  winners jsonb;
  fingerprint text;
  revision uuid;
  first_revision uuid;
  beta_original uuid;
  beta_revision uuid;
  ranking uuid[] := array[beta, alpha, gamma];
begin
  insert into auth.users(id, email) values (admin_id, 'final-admin@example.com'), (judge_id, 'final-judge@example.com');
  insert into public.staff values (admin_id, 'admin'), (judge_id, 'judge');
  insert into public.teams(id, status_token, name, captain_email, college, track, access_hash, payment_status)
  values (alpha, gen_random_uuid(), 'Alpha', 'alpha@example.com', 'SRM', 'Artificial Intelligence and Productivity', alpha::text, 'approved'),
    (beta, gen_random_uuid(), 'Beta', 'beta@example.com', 'SRM', 'AI/ML & Intelligent Systems', beta::text, 'approved'),
    (gamma, gen_random_uuid(), 'Gamma', 'gamma@example.com', 'SRM', 'Healthcare & MedTech', gamma::text, 'approved'),
    (unpaid, gen_random_uuid(), 'Unpaid', 'unpaid@example.com', 'SRM', 'Healthcare & MedTech', unpaid::text, 'not_due');
  update public.round_settings set final_opens_at = now() - interval '4 days', final_closes_at = now() - interval '2 days' where singleton;
  insert into public.judging_rounds values ('final', '[{"name":"Quality","weight":100}]', now() - interval '3 days', now() - interval '1 day');
  insert into public.project_submissions(team_id, stage, version, request_id, title, repo_url)
    select id, 'final', 1, gen_random_uuid(), name || ' project', 'https://github.com/example/project'
    from public.teams where id = any(array[alpha, beta, gamma, unpaid]);
  insert into public.judge_assignments(judge_id, team_id, stage)
    select judge_id, id, 'final' from public.teams where id = any(ranking);
  insert into public.judge_evaluations(judge_id, team_id, stage, submission_id, scores, weighted_score, finalized_at)
    select judge_id, team_id, stage, id, '{}', case when team_id = gamma then 70 else 90 end, now()
    from public.project_submissions where team_id = any(ranking);

  select id into beta_original from public.project_submissions where team_id = beta and stage = 'final';
  insert into public.project_submissions(team_id, stage, version, request_id, title, repo_url)
    values (beta, 'final', 2, gen_random_uuid(), 'Beta revised project', 'https://github.com/example/revised')
    returning id into beta_revision;
  assert public.final_results_review()->>'blocker' = 'judging_incomplete', 'stale evaluation blocks approval';
  assert (select assigned = 1 and finalized = 0 and average is null from public.judging_overview('final') where team_id = beta),
    'the scoreboard ignores finalized evaluations for previous versions';
  update public.judging_rounds set closes_at = now() + interval '1 hour' where stage = 'final';
  assert public.record_evaluation(judge_id, beta, 'final', beta_original, '{"Quality":9}', '', true) = 'submission_updated';
  assert public.record_evaluation(judge_id, beta, 'final', beta_revision, '{"Quality":8}', 'Draft', false) = 'saved';
  assert public.record_evaluation(judge_id, beta, 'final', beta_revision, '{"Quality":9}', '', true) = 'finalized';
  assert public.record_evaluation(judge_id, beta, 'final', beta_revision, '{"Quality":8}', '', true) = 'already_finalized';
  assert (select finalized = 1 and average = 90 from public.judging_overview('final') where team_id = beta),
    'the scoreboard uses the new finalized evaluation';
  update public.judging_rounds set closes_at = now() - interval '1 minute' where stage = 'final';

  set local role service_role;
  review := public.final_results_review();
  fingerprint := review->>'fingerprint';
  assert review->>'blocker' is null and jsonb_array_length(review->'candidates') = 3, 'only complete, eligible finalists can rank';
  assert public.save_final_results(judge_id, fingerprint, ranking, 1, true, 'Tie decision', null) = 'admin_required';
  assert public.save_final_results(admin_id, fingerprint, ranking, 1, true, '', null) = 'tie_reason_required';
  assert public.save_final_results(admin_id, fingerprint, array[gamma, beta, alpha], 1, true, 'Tie decision', null) = 'scores_out_of_order';
  assert public.save_final_results(admin_id, fingerprint, array[beta, beta, alpha], 1, true, 'Tie decision', null) = 'rank_every_team_once';
  assert public.save_final_results(admin_id, fingerprint, ranking, 1, true, 'Beta won the live demo tie-break.', null) = 'approved';
  first_revision := (public.final_results_review()->'approval'->>'revision')::uuid;
  assert public.published_final_winners() is null and public.published_final_result(beta) is null, 'approval is private';
  assert (select count(*) from public.email_jobs where kind = 'final_winner') = 0, 'approval does not queue emails';

  update public.judge_evaluations set weighted_score = 71 where team_id = gamma;
  assert public.save_final_results(admin_id, null, null, null, null, null, first_revision) = 'review_changed', 'changed scores invalidate approval';
  assert public.extend_final_judging(admin_id, now() + interval '1 hour', 'Correct a finalized score') = 'extended';
  assert public.final_results_review()->>'approval' is null, 'extending judging clears approval';
  assert public.final_results_review()->>'blocker' = 'judging_open', 'extended window blocks approval';
  update public.judging_rounds set closes_at = now() - interval '1 minute' where stage = 'final';
  fingerprint := public.final_results_review()->>'fingerprint';
  assert public.save_final_results(admin_id, fingerprint, ranking, 1, true, 'Beta won the live demo tie-break.', null) = 'approved';
  revision := (public.final_results_review()->'approval'->>'revision')::uuid;
  assert public.save_final_results(admin_id, null, null, null, null, null, first_revision) = 'review_changed', 'older revisions cannot publish';
  assert public.save_final_results(admin_id, null, null, null, null, null, revision) = 'published';
  assert public.save_final_results(admin_id, null, null, null, null, null, revision) = 'published', 'publication can be retried';
  assert public.extend_final_judging(admin_id, now() + interval '1 hour', 'Late extension') = 'already_published';
  assert public.save_final_results(admin_id, fingerprint, ranking, 1, true, 'Overwrite', null) = 'already_published';
  assert (select count(*) from public.email_jobs where kind = 'final_winner') = 2, 'one email per winner, including double award winners';
  assert not exists (select 1 from public.email_jobs where kind = 'final_winner' and team_id in (alpha, unpaid));

  winners := public.published_final_winners()->'winners';
  assert jsonb_array_length(winners) = 2 and winners->0->>'name' = 'Beta' and winners->1->>'name' = 'Gamma', 'public feed only shows winners';
  assert winners->0->>'project' = 'Beta revised project' and (winners->0->>'track_winner')::boolean;
  assert not ((winners->0) ?| array['team_id', 'score', 'rank']), 'public feed omits private ranking data';
  assert (public.published_final_result(alpha)->'result'->>'rank')::integer = 2, 'non-winning teams can see their own rank';
  assert public.published_final_result(unpaid)->>'result' is null, 'unranked teams have no result';
  reset role;

  assert not has_function_privilege('anon', 'public.final_results_review()', 'execute');
  assert not has_function_privilege('authenticated', 'public.published_final_result(uuid)', 'execute');
end;
$$;

rollback;
