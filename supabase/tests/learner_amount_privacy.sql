-- Run only in disposable certification. All permissions and fixtures roll back.
begin;
do $$
declare
  learner uuid := gen_random_uuid();
  family uuid := gen_random_uuid();
  mentor uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  family_link uuid := gen_random_uuid();
  mentor_link uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  actor uuid;
  until_time timestamptz := statement_timestamp() + interval '1 hour';
begin
  if has_table_privilege('authenticated','private.learner_amounts','select')
    or has_table_privilege('anon','private.learner_amounts','select')
    or has_table_privilege('authenticated','private.learner_amount_consent','insert')
    or has_function_privilege('authenticated','private.amount_pair_allowed(uuid,uuid,uuid)','execute')
  then raise exception 'Runtime access must stay disabled'; end if;
  grant usage on schema private to authenticated;
  grant select on private.learner_amounts to authenticated;
  grant select,insert,delete on private.learner_amount_consent to authenticated;
  grant execute on function private.amount_pair_allowed(uuid,uuid,uuid) to authenticated;
  foreach actor in array array[learner,family,mentor,outsider] loop
    insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
    insert into public.profiles(id,username,role,is_active,onboarding_completed)
    values(actor,'qa'||left(actor::text,8),case actor when family then 'family' when mentor then 'mentor' else 'scholar' end,true,true)
    on conflict(id) do update set role=excluded.role,is_active=true,onboarding_completed=true;
  end loop;
  insert into public.support_relationships(id,scholar_id,supporter_id,supporter_email,relationship,permissions)
    values(family_link,learner,family,family::text||'@example.invalid','parent_guardian','["support_tasks"]'),
          (mentor_link,learner,mentor,mentor::text||'@example.invalid','mentor','["support_tasks"]');
  insert into private.learner_amounts(id,owner_id,amount_cents)
    values(item,learner,1250),(gen_random_uuid(),learner,3499);
  set local role authenticated;
  foreach actor in array array[family,mentor,outsider] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    if exists(select from private.learner_amounts) then raise exception 'Default disclosure'; end if;
    begin
      insert into private.learner_amount_consent values(learner,item,family_link,family,until_time);
      raise exception 'Non-owner granted access';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  if (select count(*) from private.learner_amounts)<>2 then raise exception 'Owner read'; end if;
  begin
    insert into private.learner_amount_consent values(learner,item,mentor_link,family,until_time);
    raise exception 'Wrong relationship';
  exception when insufficient_privilege then null; end;
  insert into private.learner_amount_consent values(learner,item,family_link,family,until_time);
  perform set_config('request.jwt.claim.sub',family::text,true);
  if (select array_agg(amount_cents) from private.learner_amounts) is distinct from array[1250::bigint]
    then raise exception 'Scope'; end if;
  delete from private.learner_amount_consent;
  if found then raise exception 'Recipient changed grant'; end if;
  foreach actor in array array[mentor,outsider] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    if exists(select from private.learner_amounts) then raise exception 'Wrong recipient'; end if;
  end loop;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  delete from private.learner_amount_consent where amount_id=item;
  if not found then raise exception 'Withdraw failed'; end if;
  insert into private.learner_amount_consent values(learner,item,mentor_link,mentor,until_time);
  perform set_config('request.jwt.claim.sub',family::text,true);
  if exists(select from private.learner_amounts) then raise exception 'Withdrawn'; end if;
  perform set_config('request.jwt.claim.sub',mentor::text,true);
  if (select count(*) from private.learner_amounts)<>1 then raise exception 'Mentor grant'; end if;
  reset role;
  insert into public.user_blocks(blocker_id,blocked_user_id) values(mentor,learner);
  set local role authenticated;
  if exists(select from private.learner_amounts) then raise exception 'Blocked'; end if;
  reset role;
  delete from public.user_blocks where blocker_id=mentor and blocked_user_id=learner;
  set local role authenticated;
  if exists(select from private.learner_amounts) or exists(select from private.learner_amount_consent)
    then raise exception 'Unblock restored prior consent'; end if;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  insert into private.learner_amount_consent values(learner,item,mentor_link,mentor,until_time);
  insert into private.learner_amount_consent values(learner,item,family_link,family,until_time);
  perform set_config('request.jwt.claim.sub',mentor::text,true);
  if (select count(*) from private.learner_amounts)<>1 then raise exception 'Fresh consent failed'; end if;
  reset role;
  insert into public.user_blocks(blocker_id,blocked_user_id) values(learner,mentor);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  begin
    insert into private.learner_amount_consent values(learner,item,mentor_link,mentor,until_time);
    raise exception 'Grant during block';
  exception when insufficient_privilege then null; end;
  reset role;
  delete from public.user_blocks where blocker_id=learner and blocked_user_id=mentor;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',mentor::text,true);
  if exists(select from private.learner_amounts) then raise exception 'Reverse unblock restored consent'; end if;
  perform set_config('request.jwt.claim.sub',family::text,true);
  if (select count(*) from private.learner_amounts)<>1 then raise exception 'Unrelated consent lost'; end if;
  reset role;
  -- Simulate reaching the exact deadline, without sleeping or changing host time.
  update private.learner_amount_consent set expires_at=statement_timestamp() where amount_id=item;
  set local role authenticated;
  if exists(select from private.learner_amounts) or exists(select from private.learner_amount_consent)
    then raise exception 'Expired'; end if;
  if has_table_privilege('authenticated','private.learner_consent_events','select')
    then raise exception 'Private consent log exposed'; end if;
  reset role;
  if (select count(*) from private.learner_consent_events where action='grant')<>4
    or (select count(*) from private.learner_consent_events where action='withdraw')<>1
    or (select count(*) from private.learner_consent_events where action='invalidate')<>2
    or (select count(*) from private.learner_amounts where owner_id=learner)<>2
    then raise exception 'Unexpected consent history or snapshot loss'; end if;
end $$;
rollback;
