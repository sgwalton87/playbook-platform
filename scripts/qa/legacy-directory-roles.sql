-- Mirror the observed table grants on disposable localhost and test an existing block.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable', true) is distinct from 'local-ci' then
    raise exception 'This fixture requires the guarded local database workflow';
  end if;
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000002701', 'm27-blocker@example.invalid'),
  ('00000000-0000-4000-8000-000000002702', 'm27-blocked@example.invalid'),
  ('00000000-0000-4000-8000-000000002703', 'm27-unrelated@example.invalid');

insert into public.profiles (id, username, role) values
  ('00000000-0000-4000-8000-000000002701', 'm27-blocker', 'mentor'),
  ('00000000-0000-4000-8000-000000002702', 'm27-blocked', 'mentor'),
  ('00000000-0000-4000-8000-000000002703', 'm27-unrelated', 'scholar')
on conflict (id) do update set role = excluded.role;

insert into public.support_directory_profiles (user_id, display_name, role, searchable) values
  ('00000000-0000-4000-8000-000000002701', 'Synthetic mentor A', 'mentor', true),
  ('00000000-0000-4000-8000-000000002702', 'Synthetic mentor B', 'mentor', true),
  ('00000000-0000-4000-8000-000000002703', 'Unpublished evidence', 'scholar', false);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000002701', true);

select public.set_user_block('00000000-0000-4000-8000-000000002702',true);
do $$
begin
  if not exists (select from public.support_directory_profiles
                 where user_id='00000000-0000-4000-8000-000000002702') then
    raise exception 'Expected legacy directory visibility before row 22';
  end if;
end $$;
reset role;
grant select,insert,update,delete on public.support_directory_profiles to anon, authenticated;
\i :block_file
\i :availability_file
\i :fit_file

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$
begin
  if auth.uid() is not null or exists(select from public.support_directory_profiles) then
    raise exception 'Anonymous reader saw a directory profile';
  end if;
  update public.support_directory_profiles set display_name='Anonymous update' where user_id='00000000-0000-4000-8000-000000002701';
  if found then raise exception 'Anonymous directory update'; end if;
  delete from public.support_directory_profiles where user_id='00000000-0000-4000-8000-000000002701';
  if found then raise exception 'Anonymous directory removal'; end if;
  begin
    insert into public.support_directory_profiles(user_id,role,display_name,searchable)
      values ('00000000-0000-4000-8000-000000002704','mentor','Anonymous insert',false);
    raise exception 'Anonymous directory insert';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('anon','public.set_mentor_directory_fit(text[],text[])','execute')
     or has_function_privilege('anon','public.set_mentor_directory_availability(text)','execute')
     or has_function_privilege('anon','private.can_view_support_directory_profile(uuid)','execute') then
    raise exception 'Anonymous role acquired directory RPC access';
  end if;
  raise notice 'Directory anon read, insert, update and delete denied despite four table grants';
end $$;
reset role;
set local role authenticated;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000002701';
  b constant uuid := '00000000-0000-4000-8000-000000002702';
  c constant uuid := '00000000-0000-4000-8000-000000002703';
begin
  perform set_config('request.jwt.claim.sub',b::text,true);
  if exists(select from public.support_directory_profiles where user_id=a) then
    raise exception 'Blocked account still sees blocker';
  end if;
  if not public.set_mentor_directory_availability('at_capacity')
     or not public.set_mentor_directory_fit(array['academic_planning'],array['virtual']) then
    raise exception 'Owner lost authority over unrelated directory choices';
  end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if exists(select from public.support_directory_profiles where user_id in (b,c)) then
    raise exception 'Pre-existing block lost after setters or unpublished profile visible';
  end if;
  perform set_config('request.jwt.claim.sub',c::text,true);
  if (select count(*) from public.support_directory_profiles where user_id in (a,b,c))<>3
      or not exists(select from public.support_directory_profiles where user_id=b
         and mentor_availability='at_capacity' and mentor_goals=array['academic_planning']
         and mentor_modalities=array['virtual']) then
    raise exception 'Unrelated viewer lost eligible rows or updated choices';
  end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.set_user_block(b,false);
  if not exists(select from public.support_directory_profiles where user_id=b and mentor_availability='at_capacity') then
    raise exception 'Still-published profile missing after unblock';
  end if;
  raise notice 'Legacy block survived all three directory migrations and both setters, unrelated control and unblock passed';
end $$;
rollback;
do $$
begin
  if to_regprocedure('private.can_view_support_directory_profile(uuid)') is not null
     or exists(select from public.support_directory_profiles where user_id in
        ('00000000-0000-4000-8000-000000002701','00000000-0000-4000-8000-000000002702','00000000-0000-4000-8000-000000002703'))
     or exists(select from pg_attribute where attrelid='public.support_directory_profiles'::regclass
        and attname in ('mentor_availability','mentor_goals','mentor_modalities') and not attisdropped) then
    raise exception 'Directory fixture or upgrade survived rollback';
  end if;
  raise notice 'Directory fixture rollback confirmed before normal ordered replay';
end $$;
