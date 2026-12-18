\set ON_ERROR_STOP on
begin;
create temporary table cohort (
  group_id uuid, child uuid, guardian uuid, reviewer uuid, supervisor uuid, outsider uuid, underage uuid,
  child_case uuid, supervisor_case uuid, underage_case uuid, adult_case uuid
);
insert into cohort select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
  gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
grant select on cohort to anon,authenticated;
insert into auth.users(id,email)
select id,id || '@example.invalid' from cohort
cross join lateral unnest(array[child,guardian,reviewer,supervisor,outsider,underage]) u(id);
insert into public.profiles(id,username,role)
select id,replace(id::text,'-',''),'scholar' from cohort
cross join lateral unnest(array[child,guardian,reviewer,supervisor,outsider,underage]) u(id);
insert into public.groups(id,name,creator_id,is_private) select group_id,'Fictional supervised cohort',reviewer,true from cohort;
insert into public.group_members(group_id,profile_id)
select group_id,id from cohort cross join lateral unnest(array[child,supervisor,underage]) u(id);
insert into private.supervised_group_programs select group_id,'US-CA','M27-v1',now()+interval '30 days' from cohort;
insert into private.supervised_group_reviewers select group_id,reviewer from cohort;

create temporary table public_group(id uuid);
insert into public_group values (gen_random_uuid());
grant select on public_group to anon;
insert into public.groups(id,name,creator_id,is_private)
select public_group.id,'Synthetic public group',cohort.outsider,false from public_group cross join cohort;
update public.profiles set profile_visibility='public'
where id in (select child from cohort union select outsider from cohort);
insert into public.public_profile_publication_consents(scholar_id,consent_version,consented_at)
select child,'public-profile-v1',statement_timestamp() from cohort
union all select outsider,'public-profile-v1',statement_timestamp() from cohort;

do $$
begin
  begin
    update public.groups set is_private=false where id=(select group_id from cohort);
    raise exception 'Supervised group could be made public';
  exception when check_violation then null; end;
  begin
    insert into private.supervised_group_programs
    select id,'US-CA','M27-v1',statement_timestamp()+interval '1 day' from public_group;
    raise exception 'Public group could be provisioned for supervision';
  exception when check_violation then null; end;
end;
$$;

set local role anon;
do $$
declare f cohort%rowtype;
begin
  select * into f from cohort;
  if exists (select 1 from public.groups where id=f.group_id)
    or not exists (select 1 from public.groups where id=(select id from public_group)) then
    raise exception 'Anonymous group visibility changed outside the supervised boundary';
  end if;
  if exists (select 1 from public.get_public_member_identities(array[f.child]))
    or exists (select 1 from public.get_public_scholar_identities(array[f.child]))
    or exists (select 1 from public.get_public_scholar_profile(replace(f.child::text,'-','')))
    or not exists (select 1 from public.get_public_member_identities(array[f.outsider]))
    or not exists (select 1 from public.get_public_scholar_identities(array[f.outsider]))
    or not exists (select 1 from public.get_public_scholar_profile(replace(f.outsider::text,'-',''))) then
    raise exception 'Anonymous identity projection exposed a supervised profile or hid the public control';
  end if;
end;
$$;
reset role;

set local role authenticated;
do $$
declare f cohort%rowtype;
begin
  select * into f from cohort;
  perform set_config('request.jwt.claim.sub',f.child::text,true);
  if exists (select 1 from public.groups where id=f.group_id) then raise exception 'Unverified age discovered pilot'; end if;
  begin
    perform public.review_supervised_group_participant(f.group_id,f.child,f.child_case,'minor',now()+interval '1 day',f.guardian,now()+interval '1 day');
    raise exception 'Unassigned actor reviewed pilot participant';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',f.reviewer::text,true);
  perform public.review_supervised_group_participant(f.group_id,f.child,f.child_case,'minor',now()+interval '1 day',f.guardian,now()+interval '1 day');
  perform public.review_supervised_group_participant(f.group_id,f.supervisor,f.supervisor_case,'adult',now()+interval '2 days');
  perform public.review_supervised_group_participant(f.group_id,f.underage,f.underage_case,'under_13',now()+interval '2 days');

  perform set_config('request.jwt.claim.sub',f.outsider::text,true);
  if exists (select 1 from public.get_supervised_group_choices()) then raise exception 'Outsider learned another person consent'; end if;
  begin
    perform public.set_supervised_group_choice(f.child_case,'discovery',true);
    raise exception 'Unverified guardian granted consent';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',f.underage::text,true);
  begin
    perform public.set_supervised_group_choice(f.underage_case,'discovery',true);
    raise exception 'Under-13 participant opted into discovery';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',f.child::text,true);
  perform public.set_supervised_group_choice(f.child_case,'discovery',true);
  if exists (select 1 from public.groups where id=f.group_id) then raise exception 'Scholar opted in without guardian permission'; end if;

  perform set_config('request.jwt.claim.sub',f.guardian::text,true);
  perform public.set_supervised_group_choice(f.child_case,'discovery',true);
  perform public.set_supervised_group_choice(f.child_case,'contact',true);
  if exists (select 1 from public.groups where id=f.group_id) then raise exception 'Guardian permission granted group access to guardian'; end if;

  perform set_config('request.jwt.claim.sub',f.child::text,true);
  if not exists (select 1 from public.groups where id=f.group_id) then raise exception 'Scoped discovery was not available'; end if;
  if not exists (select 1 from public.get_supervised_group_choices()
                 where case_id=f.child_case and group_name='Fictional supervised cohort' and not can_contact) then
    raise exception 'Discovery projection did not keep contact separate';
  end if;
  begin
    perform public.ensure_group_conversation(f.group_id);
    raise exception 'Discovery choice granted contact';
  exception when insufficient_privilege then null; end;
  perform public.set_supervised_group_choice(f.child_case,'contact',true);
  if public.ensure_group_conversation(f.group_id) is null then raise exception 'Consented cohort contact failed'; end if;
  if not exists (select 1 from public.get_supervised_group_choices()
                 where case_id=f.child_case and can_contact) then
    raise exception 'Consented participant did not receive a supervised group link';
  end if;

  perform set_config('request.jwt.claim.sub',f.supervisor::text,true);
  perform public.set_supervised_group_choice(f.supervisor_case,'discovery',true);
  perform public.set_supervised_group_choice(f.supervisor_case,'contact',true);
  begin
    perform public.ensure_group_conversation(f.group_id);
    raise exception 'Unassigned adult gained supervised contact';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',f.guardian::text,true);
  perform public.set_supervised_group_choice(f.child_case,'contact',false);
  perform set_config('request.jwt.claim.sub',f.child::text,true);
  if exists (select 1 from public.pbos_conversations where group_id=f.group_id) then raise exception 'Withdrawn guardian grant preserved contact'; end if;
  if not exists (select 1 from public.groups where id=f.group_id) then raise exception 'Contact withdrawal changed the distinct discovery grant'; end if;

  perform set_config('request.jwt.claim.sub',f.reviewer::text,true);
  perform public.review_supervised_group_participant(f.group_id,f.child,f.adult_case,'adult',now()+interval '4 days');
  perform set_config('request.jwt.claim.sub',f.child::text,true);
  if exists (select 1 from public.groups where id=f.group_id) then raise exception 'Age transition inherited a minor discovery grant'; end if;
  perform public.set_supervised_group_choice(f.adult_case,'discovery',true);
  if not exists (select 1 from public.groups where id=f.group_id) then raise exception 'Fresh adult discovery opt-in was denied'; end if;
end;
$$;
reset role;

insert into private.supervised_group_adults select group_id,supervisor from cohort;
set local role authenticated;
do $$
declare f cohort%rowtype;
begin
  select * into f from cohort;
  perform set_config('request.jwt.claim.sub',f.supervisor::text,true);
  if public.ensure_group_conversation(f.group_id) is null then raise exception 'Assigned and consented supervisor lacked access'; end if;
end;
$$;
reset role;

-- Leave the original notice unprocessed throughout a contact interruption.
-- A later grant must allow a new notice without renewing the queued one.
insert into private.supervised_group_adults select group_id,child from cohort;
do $$
declare
  f cohort%rowtype;
  conversation_id uuid;
  prior_message uuid := gen_random_uuid();
  fresh_message uuid := gen_random_uuid();
  prior_notice uuid;
  fresh_notice uuid;
begin
  select * into f from cohort;
  perform set_config('request.jwt.claim.sub',f.child::text,true);
  perform public.set_supervised_group_choice(f.adult_case,'contact',true);
  conversation_id := public.ensure_group_conversation(f.group_id);
  perform set_config('request.jwt.claim.sub',f.supervisor::text,true);
  insert into public.pbos_messages(id,conversation_id,sender_id,body,idempotency_key)
  values (prior_message,conversation_id,f.supervisor,'Synthetic pre-withdrawal notice','m27-withdrawal-prior');
  perform public.finalize_governed_message_delivery(prior_message,'[]');
  update public.pbos_notification_outbox set created_at=clock_timestamp()
  where owner_id=f.child and event_key='message:'||prior_message and state='PENDING'
  returning id into prior_notice;
  if prior_notice is null then raise exception 'Fixture did not queue a notice'; end if;

  perform set_config('request.jwt.claim.sub',f.child::text,true);
  perform public.set_supervised_group_choice(f.adult_case,'contact',false);
  perform public.set_supervised_group_choice(f.adult_case,'contact',true);
  if public.check_notification_delivery(prior_notice)
     or (public.finalize_notification_delivery(prior_notice)).id is not null then
    raise exception 'An undrained notice regained authority after contact was regranted';
  end if;

  perform set_config('request.jwt.claim.sub',f.supervisor::text,true);
  insert into public.pbos_messages(id,conversation_id,sender_id,body,idempotency_key)
  values (fresh_message,conversation_id,f.supervisor,'Synthetic post-regrant notice','m27-regrant-fresh');
  perform public.finalize_governed_message_delivery(fresh_message,'[]');
  update public.pbos_notification_outbox set created_at=clock_timestamp()
  where owner_id=f.child and event_key='message:'||fresh_message and state='PENDING'
  returning id into fresh_notice;
  perform set_config('request.jwt.claim.sub',f.child::text,true);
  if fresh_notice is null or not public.check_notification_delivery(fresh_notice) then
    raise exception 'A fresh notice after regrant could not be delivered';
  end if;
end;
$$;

update private.supervised_group_age_reviews set verified_until=now()-interval '1 second'
where case_id=(select supervisor_case from cohort);
set local role authenticated;
do $$
declare f cohort%rowtype;
begin
  select * into f from cohort;
  perform set_config('request.jwt.claim.sub',f.supervisor::text,true);
  if exists (select 1 from public.pbos_conversations where group_id=f.group_id)
     or exists (select 1 from public.groups where id=f.group_id) then
    raise exception 'Expired evidence preserved pilot access';
  end if;
end;
$$;
reset role;
create temporary table departure_revisions as
select viewer_id,revision from public.group_inbox_invalidations
where viewer_id in (select child from cohort union select supervisor from cohort);
delete from public.group_members using cohort
where group_members.group_id=cohort.group_id and group_members.profile_id=cohort.supervisor;
do $$
begin
  if (select count(*) from departure_revisions)<>2
     or exists (select 1 from departure_revisions d
       left join public.group_inbox_invalidations i using(viewer_id)
       where i.revision is null or i.revision<=d.revision) then
    raise exception 'Supervised author departure did not invalidate all affected Inbox viewers';
  end if;
end;
$$;
rollback;
