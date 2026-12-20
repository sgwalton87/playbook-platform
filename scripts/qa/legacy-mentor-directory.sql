-- Playbook OS Engineering, 20 Dec 2026. Check existing rows through the three
-- mentor directory patches. Roll back before the normal ordered upgrade.
\set ON_ERROR_STOP on
begin;
select set_config('test.local_host', :'HOST', true);
do $$
begin
  if current_setting('test.local_host') is distinct from '127.0.0.1'
    or current_setting('pbos.disposable',true) is distinct from 'local-ci'
    or to_regprocedure('private.can_view_support_directory_profile(uuid)') is not null
    or exists (select from public.support_directory_profiles) then
    raise exception 'Requires the empty pre-upgrade localhost directory';
  end if;
end $$;

insert into auth.users (id,email) values
 ('00000000-0000-4000-8000-00000000ad41','directory-owner@example.invalid'),
 ('00000000-0000-4000-8000-00000000ad42','directory-viewer@example.invalid');
insert into public.profiles (id,username,role) values
 ('00000000-0000-4000-8000-00000000ad41','fit_owner','mentor'),
 ('00000000-0000-4000-8000-00000000ad42','fit_viewer','scholar')
on conflict (id) do update set role=excluded.role;
insert into public.support_directory_profiles(user_id,display_name,role,searchable,expertise)
values ('00000000-0000-4000-8000-00000000ad41','Existing mentor','mentor',true,array['Planning']);
create temporary table original_directory on commit drop as select * from public.support_directory_profiles;

\i :block_file
\i :availability_file
\i :fit_file

do $$
begin
  if exists (select * from original_directory except
      select id,user_id,role,display_name,organization,expertise,searchable,created_at
      from public.support_directory_profiles)
    or exists (select from public.support_directory_profiles where mentor_availability is not null
      or cardinality(mentor_goals)<>0 or cardinality(mentor_modalities)<>0) then
    raise exception 'Directory upgrade altered evidence or invented fit choices';
  end if;
  if has_function_privilege('anon','public.set_mentor_directory_fit(text[],text[])','execute')
    or has_function_privilege('anon','public.set_mentor_directory_availability(text)','execute')
    or has_function_privilege('authenticated','private.clear_unpublished_mentor_fit()','execute') then
    raise exception 'Unexpected setter or trigger grants';
  end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ad41';
do $$
begin
  if public.set_mentor_directory_availability('at_capacity') is not true
    or public.set_mentor_directory_fit(array['career_exploration','career_exploration'],array['virtual']) is not true
    then raise exception 'Published owner could not set availability or fit'; end if;
  begin
    perform public.set_mentor_directory_fit(array['unapproved'],array['virtual']);
    raise exception 'Invalid goal saved';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.support_directory_profiles set mentor_availability='open' where user_id=auth.uid();
    if found then raise exception 'Published profile allowed direct update'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ad42';
do $$
begin
  if public.set_mentor_directory_fit(array['academic_planning'],array['in_person']) is not false
    or public.set_mentor_directory_availability('open') is not false then
    raise exception 'Unlisted viewer obtained update authority';
  end if;
  if not exists (select from public.support_directory_profiles where mentor_availability='at_capacity'
    and mentor_goals=array['career_exploration'] and mentor_modalities=array['virtual']) then
    raise exception 'Published owner choices missing or overwritten';
  end if;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ad41';
update public.support_directory_profiles set searchable=false where user_id=auth.uid();
do $$
begin
  if public.set_mentor_directory_fit(array['academic_planning'],array['virtual']) is not false
    or public.set_mentor_directory_availability('open') is not false then
    raise exception 'Unpublished owner could use a publication setter';
  end if;
  begin
    update public.support_directory_profiles set searchable=true where user_id=auth.uid();
    if found then raise exception 'Owner self-published a withdrawn profile'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ad42';
do $$
begin
  if exists (select from public.support_directory_profiles) then
    raise exception 'Withdrawn profile visible to viewer';
  end if;
end $$;
reset role;
-- Simulate a governed re-publication only in this disposable transaction.
update public.support_directory_profiles set searchable=true
where user_id='00000000-0000-4000-8000-00000000ad41';
set local role authenticated;
do $$
begin
  if not exists (select from public.support_directory_profiles where searchable
    and mentor_goals='{}' and mentor_modalities='{}' and expertise=array['Planning']
    and mentor_availability='at_capacity') then
    raise exception 'Re-publication revived old fit or lost expertise/capacity';
  end if;
end $$;
rollback;
\echo 'Mentor upgrade PASS: preserved prior evidence, owner controls, withdrawal, fresh fit and retained capacity.'
