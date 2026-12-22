-- Execute only against the GitHub disposable database. Roll back temporary grants and fixtures.
begin;
do $$
declare
  learner uuid := gen_random_uuid();
  mentor uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  link uuid := gen_random_uuid();
  partner uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  other_item uuid := gen_random_uuid();
  cred uuid := gen_random_uuid();
  course text := 'rec-'||learner::text;
  actor uuid;
  k uuid;
  declined uuid;
  expired uuid;
  second uuid;
  receipt jsonb;
  report jsonb;
  action text;
  who text;
begin
  foreach who in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(who,'private.letter_action(uuid,text,uuid,text)','execute')
      or has_function_privilege(who,'private.invite_letter(uuid,timestamptz)','execute')
      or has_function_privilege(who,'private.scholarship_action(uuid,text)','execute')
      or has_table_privilege(who,'private.letter_submissions','select,insert,update,delete')
      or has_table_privilege(who,'private.letter_invites','select,insert,update,delete')
      or has_table_privilege(who,'private.letter_audit','select,insert,update,delete')
      or has_table_privilege(who,'private.scholarship_tracking','select,insert,update,delete')
    then raise exception 'Dormant functions and tables must stay private'; end if;
  end loop;
  grant usage on schema private to authenticated;
  grant execute on function private.invite_letter(uuid,timestamptz),
    private.letter_action(uuid,text,uuid,text), private.scholarship_action(uuid,text) to authenticated;
  foreach actor in array array[learner,mentor,stranger] loop
    insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
    insert into public.profiles(id,username,role,is_active,onboarding_completed)
      values(actor,'qa'||left(actor::text,8),case when actor=mentor then 'mentor' else 'scholar' end,true,true)
      on conflict(id) do update set role=excluded.role,is_active=true,onboarding_completed=true;
  end loop;
  insert into public.support_relationships(id,scholar_id,supporter_id,supporter_email,relationship,permissions)
    values(link,learner,mentor,mentor::text||'@example.invalid','mentor','["support_tasks"]');
  insert into public.learning_courses(slug,title,description,pillar,certificate_name,status)
    values(course,'Fixture','Isolated test','Learning','Completion','published');
  insert into public.learning_credentials(id,user_id,course_slug,credential_name)
    values(cred,learner,course,'Verified course');
  insert into public.brand_partners(id,partner_key,name,category) values(partner,partner::text,'Fixture','education');
  insert into public.marketplace_opportunities(id,partner_id,created_by,opportunity_type,title,description,status,published_at)
    select n,partner,learner,'scholarship','Fixture award','Fictional scholarship for isolated testing','published',now()
    from unnest(array[item,other_item]) n;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  set local role authenticated;
  report := private.scholarship_action(item,'report');
  if report->>'reported_at' is null or report is distinct from private.scholarship_action(item,'report')
    then raise exception 'Duplicated report'; end if;
  perform private.scholarship_action(item,'submitted');
  if private.scholarship_action(item,'read')->>'self_reported' is distinct from 'submitted'
    then raise exception 'Submission lost'; end if;
  perform private.scholarship_action(item,'awarded');
  perform private.scholarship_action(other_item,'submitted');
  perform private.scholarship_action(other_item,'declined');
  if private.scholarship_action(item,'read')->>'self_reported' is distinct from 'awarded'
    or private.scholarship_action(other_item,'read')->>'self_reported' is distinct from 'declined'
    then raise exception 'Outcome lost'; end if;
  begin perform private.scholarship_action(item,'declined'); raise exception 'Overwrote outcome';
    exception when insufficient_privilege then null; end;
  k := private.invite_letter(link,now()+interval '1 hour');
  second := private.invite_letter(link,now()+interval '1 hour');
  declined := private.invite_letter(link,now()+interval '1 hour');
  expired := private.invite_letter(link,now()+interval '1 hour');
  perform private.letter_action(k,'reference',cred);
  reset role;
  update private.letter_invites set expires_at=now()-interval '1 second' where id=expired;
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  set local role authenticated;
  begin perform private.scholarship_action(item,'read'); raise exception 'Report disclosed';
    exception when insufficient_privilege then null; end;
  begin perform private.letter_action(k,'accept'); raise exception 'Forwarded invitation';
    exception when insufficient_privilege then null; end;
  begin perform private.invite_letter(link,now()+interval '1 hour'); raise exception 'Borrowed relationship';
    exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',mentor::text,true);
  begin perform private.letter_action(expired,'accept'); raise exception 'Expired invitation';
    exception when insufficient_privilege then null; end;
  perform private.letter_action(declined,'decline');
  begin perform private.letter_action(declined,'accept'); raise exception 'Decline reversed';
    exception when insufficient_privilege then null; end;
  perform private.letter_action(k,'accept');
  begin perform private.letter_action(k,'accept'); raise exception 'Reused invite';
    exception when insufficient_privilege then null; end;
  perform private.letter_action(k,'opt-in');
  if private.letter_action(k,'status')->>'reminder_allowed' is distinct from 'true'
    then raise exception 'Preference missing'; end if;
  perform private.letter_action(k,'opt-out');
  if private.letter_action(k,'status')->>'reminder_allowed' is distinct from 'false'
    then raise exception 'Reminder still allowed'; end if;
  if private.letter_action(k,'preview')->>'name' is distinct from 'Verified course'
    then raise exception 'Missing source'; end if;
  begin perform private.letter_action(k,'assist',null,'Uncited claim'); raise exception 'Unsupported claim';
    exception when insufficient_privilege then null; end;
  perform private.letter_action(k,'assist',cred);
  if coalesce(private.letter_action(k,'read')->>'draft','') not like 'Template-assisted.%'||cred::text||'%'
    or private.letter_action(k,'status')->>'state' is distinct from 'accepted'
    then raise exception 'Disclosure, citation or control failed'; end if;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  foreach action in array array['read','submit','draft','upload-text','assist','accept'] loop
    begin perform private.letter_action(k,action,cred,'attempt'); raise exception 'Scholar gained writer access';
      exception when insufficient_privilege then null; end;
  end loop;
  perform private.letter_action(k,'reference',null);
  perform set_config('request.jwt.claim.sub',mentor::text,true);
  if private.letter_action(k,'preview') <> '{}'::jsonb or private.letter_action(k,'read')->>'draft' is not null
    then raise exception 'Removed reference retained'; end if;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  perform private.letter_action(k,'reference',cred);
  perform set_config('request.jwt.claim.sub',mentor::text,true);
  perform private.letter_action(k,'assist',cred);
  reset role;
  update public.learning_credentials set revoked_at=clock_timestamp() where id=cred;
  set local role authenticated;
  if private.letter_action(k,'preview') <> '{}'::jsonb then raise exception 'Revoked source disclosed'; end if;
  foreach action in array array['read','submit'] loop
    begin perform private.letter_action(k,action); raise exception 'Revoked citation accepted';
      exception when insufficient_privilege then null; end;
  end loop;
  perform private.letter_action(k,'draft',null,'Private first draft');
  foreach action in array array['<script>','%PDF-1.4','  ',repeat('a',16001)] loop
    begin perform private.letter_action(k,'upload-text',null,action); raise exception 'Invalid upload accepted';
      exception when invalid_parameter_value then null; end;
  end loop;
  perform private.letter_action(k,'upload-text',null,'Private final text');
  receipt := private.letter_action(k,'submit');
  if receipt->>'receipt' is distinct from k::text or private.letter_action(k,'submit') is distinct from receipt
    then raise exception 'Retry changed receipt'; end if;
  begin perform private.letter_action(k,'draft',null,'replacement'); raise exception 'Edited submission';
    exception when insufficient_privilege then null; end;
  if private.letter_action(k,'read')->>'body' is distinct from 'Private final text'
    then raise exception 'Snapshot mismatch'; end if;
  reset role;
  update public.profiles set is_active=false where id=mentor;
  set local role authenticated;
  begin perform private.letter_action(k,'read'); raise exception 'Inactive writer still has access';
    exception when insufficient_privilege then null; end;
  reset role;
  update public.profiles set is_active=true where id=mentor;
  set local role authenticated;
  perform private.letter_action(second,'accept');
  perform private.letter_action(second,'draft',null,'Expired letter');
  perform private.letter_action(second,'submit');
  perform set_config('request.jwt.claim.sub',learner::text,true);
  begin perform private.letter_action(k,'read'); raise exception 'Scholar saw private letter';
    exception when insufficient_privilege then null; end;
  perform private.letter_action(k,'withdraw');
  reset role;
  update private.letter_invites set expires_at=now()-interval '1 second' where id=second;
  perform set_config('request.jwt.claim.sub',mentor::text,true);
  set local role authenticated;
  foreach actor in array array[k,second] loop
    begin perform private.letter_action(actor,'read'); raise exception 'Closed letter still readable';
      exception when insufficient_privilege then null; end;
  end loop;
  reset role;
  if (select count(*) from private.letter_audit a where a.invite=k and a.action='submit')<>1
    or not exists(select from private.letter_audit a where a.invite=k and a.action='withdraw')
    or (select body from private.letter_submissions where invite=k) is distinct from 'Private final text'
    or (select count(*) from private.scholarship_tracking where listing=item and reported_at is not null)<>1
    then raise exception 'Audit or immutable submission failed'; end if;
end $$;
rollback;
