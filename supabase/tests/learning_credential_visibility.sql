-- Disposable database only. A privileged fixture supplies the final disposition.
begin;
do $$
declare
  actor uuid := gen_random_uuid();
  course text := 'fixture-' || actor::text;
  first_result record;
  retry record;
  balance_before record;
  balance_after record;
  other_badge uuid := gen_random_uuid();
begin
  insert into auth.users(id,email) values (actor,actor::text || '@example.invalid');
  insert into public.profiles(id,username,role,profile_mode,onboarding_completed,is_active)
    values (actor,'proof' || left(actor::text,8),'scholar','scholar',true,true)
    on conflict(id) do update set role='scholar',profile_mode='scholar',onboarding_completed=true,is_active=true;
  insert into public.learning_courses(slug,title,description,pillar,certificate_name,status)
    values(course,'Fixture','Isolated test','Learning','Completion','published');
  insert into public.learning_modules(course_slug,module_key,position,title,summary,content)
    values(course,'last',1,'Finish','Fixture','Fixture');
  insert into public.achievement_badges(id,user_id,badge_key,badge_name,description,source_type,source_id)
    values(other_badge,actor,'other','Other','Unrelated','fixture',course);
  perform set_config('request.jwt.claim.sub',actor::text,true);
  set local role authenticated;
  select * into strict first_result from public.complete_learning_module(course,'last',null);
  select * into strict retry from public.complete_learning_module(course,'last',null);
  if first_result.credential_id is null or first_result.badge_id is null
    or retry.credential_id is distinct from first_result.credential_id
    or retry.badge_id is distinct from first_result.badge_id
    or retry.coins_awarded is distinct from 0 or retry.xp_awarded is distinct from 0
    or (select count(*) from public.learning_credentials where course_slug=course) <> 1
    or not exists(select from public.learning_credentials where id=first_result.credential_id
      and evidence->>'completed_modules'='1' and evidence->>'required_modules'='1')
    or not exists(select from public.achievement_badges where id=first_result.badge_id) then
    raise exception 'Missing evidence or duplicate completion';
  end if;
  if has_column_privilege('authenticated','public.learning_credentials','revoked_at','UPDATE')
    or has_column_privilege('authenticated','public.learning_credentials','revoked_at','INSERT') then
    raise exception 'Learners cannot decide withdrawal';
  end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if exists(select from public.learning_credentials where id=first_result.credential_id)
    or exists(select from public.achievement_badges where id=first_result.badge_id) then
    raise exception 'Cross-account visibility';
  end if;
  reset role;
  select coin_balance,xp into strict balance_before from public.profiles where id=actor;
  update public.learning_credentials set revoked_at=now() where id=first_result.credential_id;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  set local role authenticated;
  select * into strict retry from public.complete_learning_module(course,'last',null);
  if exists(select from public.learning_credentials where course_slug=course)
    or exists(select from public.achievement_badges where source_id=course and badge_key='course-complete')
    or not exists(select from public.achievement_badges where id=other_badge) then
    raise exception 'Withdrawn result visible or unrelated badge lost';
  end if;
  reset role;
  select coin_balance,xp into strict balance_after from public.profiles where id=actor;
  if balance_before is distinct from balance_after
    or (select count(*) from public.coin_ledger where scholar_id=actor and event_type='course.completed') <> 1
    or (select count(*) from public.reward_events where scholar_id=actor and event_type='course.completed') <> 1
    or not exists(select from public.learning_credentials where id=first_result.credential_id and revoked_at is not null)
    or not exists(select from public.achievement_badges where id=first_result.badge_id) then
    raise exception 'Reward drift or original evidence lost';
  end if;
end;
$$;
rollback;
