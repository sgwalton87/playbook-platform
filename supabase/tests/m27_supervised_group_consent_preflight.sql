\set ON_ERROR_STOP on
begin;
create temporary table cohort (
  group_id uuid, child uuid, guardian uuid, reviewer uuid, supervisor uuid, outsider uuid, underage uuid,
  child_case uuid, supervisor_case uuid, underage_case uuid, adult_case uuid
);
insert into cohort select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
  gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
grant select on cohort to authenticated;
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
rollback;
