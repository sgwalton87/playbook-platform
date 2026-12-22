-- Disposable PostgreSQL only. Temporary grants and fictional records roll back.
begin;
do $$
declare
  owner_key uuid := gen_random_uuid();
  other_key uuid := gen_random_uuid();
  actor uuid;
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  course text;
  doc uuid;
  expired uuid;
  withdrawn uuid;
  erased uuid;
  cutoff timestamptz := now()+interval '1 hour';
  before_edit jsonb;
  receipt jsonb;
  who text;
begin
  foreach who in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(who,'private.goal_history(bigint,text[],bigint)','execute')
      or has_function_privilege(who,'private.resume_copy(text,uuid,uuid[],timestamptz)','execute')
      or has_table_privilege(who,'private.goal_revisions','select,insert,update,delete')
      or has_table_privilege(who,'private.resume_copies','select,insert,update,delete')
      then raise exception 'Runtime access enabled'; end if;
  end loop;
  grant usage on schema private to authenticated;
  grant execute on function private.goal_history(bigint,text[],bigint),
    private.resume_copy(text,uuid,uuid[],timestamptz) to authenticated;
  foreach actor in array array[owner_key,other_key] loop
    insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
    insert into public.profiles(id,username,role,profile_mode,is_active,onboarding_completed)
      values(actor,'qa'||left(actor::text,8),'scholar','scholar',true,true)
      on conflict(id) do update set role='scholar',profile_mode='scholar',is_active=true,onboarding_completed=true;
  end loop;
  foreach actor in array array[first_id,second_id] loop
    course := 'fixture-'||actor::text;
    insert into public.learning_courses(slug,title,description,pillar,certificate_name,status)
      values(course,'Fixture','Isolated test','Learning','Completion','published');
    insert into public.learning_credentials(id,user_id,course_slug,credential_name)
      values(actor,owner_key,course,'Same title');
  end loop;
  perform set_config('request.jwt.claim.sub',owner_key::text,true);
  set local role authenticated;
  perform private.goal_history(0,array['Coach','Team','Training','Visit']);
  perform private.goal_history(1,array['Designer','Art','Portfolio','Sketch']);
  begin perform private.goal_history(1,null,1); raise exception 'Stale write';
    exception when serialization_failure then null; end;
  perform private.goal_history(2,null,1);
  if private.goal_history()->2->>'path' is distinct from 'Coach' then raise exception 'Undo failed'; end if;
  doc := (private.resume_copy('create',null,array[second_id,first_id],cutoff)->>'id')::uuid;
  expired := (private.resume_copy('create',null,array[first_id],cutoff)->>'id')::uuid;
  withdrawn := (private.resume_copy('create',null,array[first_id],cutoff)->>'id')::uuid;
  erased := (private.resume_copy('create',null,array[first_id],cutoff)->>'id')::uuid;
  before_edit := private.resume_copy('export',doc);
  if before_edit->'credentials'->0->>'id' is distinct from second_id::text
    or before_edit->'credentials'->1->>'id' is distinct from first_id::text
    then raise exception 'Duplicate titles collapsed or reordered'; end if;
  reset role;
  update private.resume_copies set expires_at=now()-interval '1 second' where id=expired;
  update public.learning_credentials set credential_name='Revised' where id=first_id;
  perform set_config('request.jwt.claim.sub',other_key::text,true);
  set local role authenticated;
  if private.goal_history()<>'[]'::jsonb then raise exception 'History disclosed'; end if;
  begin perform private.goal_history(0,null,1); raise exception 'Foreign restore';
    exception when insufficient_privilege then null; end;
  begin perform private.resume_copy('create',null,array[first_id],cutoff); raise exception 'Foreign source';
    exception when insufficient_privilege then null; end;
  begin perform private.resume_copy('export',doc); raise exception 'Foreign export';
    exception when insufficient_privilege then null; end;
  begin perform private.resume_copy('request-erasure',doc); raise exception 'Foreign withdrawal';
    exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner_key::text,true);
  if private.goal_history(3,null,2)->3->>'path' is distinct from 'Designer'
    then raise exception 'Restore failed'; end if;
  if private.resume_copy('export',doc) is distinct from before_edit then raise exception 'Snapshot drift'; end if;
  perform private.resume_copy('withdraw',withdrawn);
  receipt := private.resume_copy('request-erasure',erased);
  if receipt->>'erasureRequestedAt' is null or receipt is distinct from private.resume_copy('request-erasure',erased)
    then raise exception 'Erasure request lost or duplicated'; end if;
  foreach actor in array array[expired,withdrawn,erased] loop
    begin perform private.resume_copy('export',actor); raise exception 'Closed export';
      exception when insufficient_privilege then null; end;
  end loop;
  reset role;
  update public.learning_credentials set revoked_at=clock_timestamp() where id=second_id;
  set local role authenticated;
  begin perform private.resume_copy('export',doc); raise exception 'Revoked source';
    exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
