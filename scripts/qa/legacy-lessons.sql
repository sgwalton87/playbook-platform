-- Playbook OS Engineering, 2026-12-20. Disposable upgrade only.
-- Run the real lesson migration between pre-existing and new learner journeys.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable',true) is distinct from 'local-ci'
     or to_regprocedure('private.check_finance_lesson()') is not null then
    raise exception 'Expected the disposable pre-upgrade database';
  end if;
end $$;

insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-00000000bc01','prior-credit@example.invalid'),
  ('00000000-0000-4000-8000-00000000bc02','fresh-credit@example.invalid');
insert into public.profiles(id,username,role,profile_mode,onboarding_completed)
values
  ('00000000-0000-4000-8000-00000000bc01','lesson_prior','scholar','scholar',true),
  ('00000000-0000-4000-8000-00000000bc02','lesson_fresh','scholar','scholar',true)
on conflict(id) do update set role='scholar',profile_mode='scholar',onboarding_completed=true;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000bc01';
do $$
begin
  if not exists (select from public.complete_learning_module(
      'money-in-the-game','budget','A prior budget submitted before the rule.') where module_completed) then
    raise exception 'Pre-upgrade budget credit missing';
  end if;
end $$;
reset role;
create temporary table prior_credit on commit drop as
  select * from public.learning_module_progress
  where user_id='00000000-0000-4000-8000-00000000bc01'
    and course_slug='money-in-the-game' and module_key='budget';

\i :upgrade_file

-- The learner who already earned credit can revise work without a second award.
set local role authenticated;
do $$
begin
  perform public.submit_learning_module_work('money-in-the-game','budget','{"revision":2}');
  if not exists (select from public.complete_learning_module(
      'money-in-the-game','budget','A new reflection on the same budget.')
      where not module_completed and coins_awarded=0 and xp_awarded=0) then
    raise exception 'Retry of prior budget credit changed the award';
  end if;
end $$;

-- A different learner cannot borrow the earlier credit. Require the exact
-- prerequisite error, not a generic failure from role, RLS or reflection checks.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000bc02';
do $$
declare
  lesson text;
  first_award record;
  retry record;
  course constant text := 'money-in-the-game';
  reflection constant text := 'Plan savings and expenses before making purchases.';
begin
  begin
    perform public.submit_learning_module_work(course,'budget','{"draft":true}');
    raise exception 'Work allowed out of sequence';
  exception when sqlstate 'P0039' then null;
  end;
  begin
    perform public.complete_learning_module(course,'budget',reflection);
    raise exception 'Completion allowed out of sequence';
  exception when sqlstate 'P0039' then null;
  end;
  if exists (select from public.learning_module_progress where user_id=auth.uid() and course_slug=course)
     or exists (select from public.learning_module_responses where user_id=auth.uid() and course_slug=course) then
    raise exception 'Denied request persisted learner data';
  end if;

  -- Finish the canonical course, then replay its last command.
  for lesson in select module_key from public.learning_modules
                where course_slug=course and required order by position loop
    perform public.submit_learning_module_work(course,lesson,'{"draft":false}');
    select * into strict first_award from public.complete_learning_module(course,lesson,reflection);
    if first_award.module_completed is distinct from true then
      raise exception 'In-sequence module was not credited';
    end if;
  end loop;
  if first_award.credential_id is null or first_award.badge_id is null then
    raise exception 'Course award missing';
  end if;
  select * into strict retry from public.complete_learning_module(course,lesson,reflection);
  if retry.module_completed is distinct from false or retry.coins_awarded is distinct from 0
     or retry.xp_awarded is distinct from 0 or retry.credential_id is distinct from first_award.credential_id
     or retry.badge_id is distinct from first_award.badge_id then
    raise exception 'Repeated completion changed the credential, badge or rewards';
  end if;
end $$;
reset role;

do $$
declare
  fresh constant uuid := '00000000-0000-4000-8000-00000000bc02';
begin
  if (select count(*) from prior_credit)<>1 or exists (
      select * from prior_credit except select * from public.learning_module_progress
    ) then raise exception 'Prior credit changed during upgrade or retry'; end if;
  if (select count(*) from public.learning_credentials
       where user_id=fresh and course_slug='money-in-the-game')<>1
     or (select count(*) from public.achievement_badges
       where user_id=fresh and badge_key='course-complete' and source_id='money-in-the-game')<>1
     or (select count(*) from public.coin_ledger
       where scholar_id=fresh and event_type='course.completed' and source_id='money-in-the-game')<>1
     or (select count(*) from public.reward_events
       where scholar_id=fresh and event_type='course.completed' and source_id='money-in-the-game')<>1 then
    raise exception 'Expected one credential, badge, course reward and event';
  end if;
end $$;
rollback;
\echo 'Lesson upgrade passed: prior credit preserved, early work and completion denied, one course award on replay.'
