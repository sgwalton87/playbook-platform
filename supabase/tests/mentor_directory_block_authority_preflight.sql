\set ON_ERROR_STOP on

begin;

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
do $$
begin
  if (select count(*) from public.support_directory_profiles where user_id in (
    '00000000-0000-4000-8000-000000002702', '00000000-0000-4000-8000-000000002703')) <> 1 then
    raise exception 'Unexpected directory visibility before blocking';
  end if;
end $$;

select public.set_user_block('00000000-0000-4000-8000-000000002702', true);
do $$
begin
  if exists (
    select from public.support_directory_profiles where user_id = '00000000-0000-4000-8000-000000002702'
  ) then
    raise exception 'Blocked mentor is still visible to blocker';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000002702', true);
do $$
begin
  if exists (
    select from public.support_directory_profiles where user_id = '00000000-0000-4000-8000-000000002701'
  ) then
    raise exception 'Blocker is still visible to blocked mentor';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000002703', true);
do $$
begin
  if (select count(*) from public.support_directory_profiles where user_id in (
    '00000000-0000-4000-8000-000000002701', '00000000-0000-4000-8000-000000002702',
    '00000000-0000-4000-8000-000000002703')) <> 3 then
    raise exception 'An unrelated viewer lost published rows or their own unpublished row';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000002701', true);
select public.set_user_block('00000000-0000-4000-8000-000000002702', false);
do $$
begin
  if not exists (
    select from public.support_directory_profiles where user_id = '00000000-0000-4000-8000-000000002702'
  ) then
    raise exception 'Unblocking did not restore the still-published directory row';
  end if;
  if has_function_privilege('authenticated', 'private.user_block_exists(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'private.can_view_support_directory_profile(uuid)', 'EXECUTE') then
    raise exception 'Directory policy exposed broader block authority';
  end if;
end $$;

rollback;
