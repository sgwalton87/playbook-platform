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

-- Two owners completing the same course and two indistinguishable display titles.
begin;
do $$
declare
 learner uuid := gen_random_uuid();
 peer uuid := gen_random_uuid();
 first_slug text := 'one-'||learner;
 second_slug text := 'two-'||learner;
 who uuid;
 slug_value text;
 first_id uuid;
 other_id uuid;
begin
 if has_table_privilege('anon','public.resume_learning_proof','select')
   or has_table_privilege('authenticated','public.resume_learning_proof','update') then
   raise exception 'Unexpected resume proof grants';
 end if;
 foreach slug_value in array array[first_slug,second_slug] loop
  insert into public.learning_courses(slug,title,description,pillar,certificate_name,status)
    values(slug_value,'Same title','Disposable only','Learning','Leadership','published');
  insert into public.learning_modules(course_slug,module_key,position,title,summary,content)
    values(slug_value,'last',1,'Finish','Fixture','Fixture');
 end loop;
 foreach who in array array[learner,peer] loop
  insert into auth.users(id,email) values(who,who::text||'@example.invalid');
  insert into public.profiles(id,username,role,profile_mode,onboarding_completed,is_active)
    values(who,'proof'||left(who::text,8),'scholar','scholar',true,true)
    on conflict(id) do update set role='scholar',profile_mode='scholar',onboarding_completed=true,is_active=true;
  perform set_config('request.jwt.claim.sub',who::text,true);
  set local role authenticated;
  perform public.complete_learning_module(first_slug,'last',null);
  if who=learner then
    perform public.complete_learning_module(second_slug,'last',null);
    select id into strict first_id from public.resume_learning_proof where course_slug=first_slug;
    select id into strict other_id from public.resume_learning_proof where course_slug=second_slug;
    if first_id=other_id or (select count(*) from public.resume_learning_proof
      where issuer='Playbook Learning' and outcome='completed' and verification='current'
       and credential_name='Leadership' and issued_at is not null)<>2 then raise exception 'Missing issuer evidence'; end if;
  elsif (select count(*) from public.resume_learning_proof)<>1
    or exists(select from public.resume_learning_proof where user_id<>peer) then
    raise exception 'Invalid cross-owner proof';
  end if;
  reset role;
 end loop;
 update public.learning_credentials set revoked_at=now() where id=first_id;
 perform set_config('request.jwt.claim.sub',learner::text,true);
 set local role authenticated;
 if (select count(*) from public.resume_learning_proof)<>1 or
  not exists(select from public.resume_learning_proof where id=other_id)
  then raise exception 'Wrong proof after withdrawal'; end if;
 reset role;
 update public.reward_events set processed=false where scholar_id=learner and event_type='course.completed' and source_id=second_slug;
 set local role authenticated;
 if exists(select from public.resume_learning_proof) then raise exception 'Missing completion receipt accepted'; end if;
 reset role;
end $$;
rollback;
