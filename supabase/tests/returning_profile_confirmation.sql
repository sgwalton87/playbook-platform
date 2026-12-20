-- The callback revisits a profile populated by the Auth signup trigger.
-- Exercise the public invoker wrapper as the owner on disposable localhost.
do $$
begin
  if current_setting('test.local_profile_preflight',true) is distinct from 'yes' then
    raise exception 'Run inside the disposable profile preflight transaction';
  end if;
  -- The managed project already binds this trigger. Fresh local stacks may lack it.
  if not exists (select from pg_trigger where tgrelid='auth.users'::regclass
      and tgname='on_auth_user_created') then
    create trigger on_auth_user_created after insert on auth.users
      for each row execute function public.handle_new_user();
  end if;
end $$;

insert into auth.users(id,email,raw_user_meta_data)
values ('00000000-0000-4000-8000-00000000fe11','profile-return@example.invalid',
        '{"role":"scholar","username":"profile_return_fe11"}'::jsonb);
do $$
begin
  if not exists (select from public.profiles
    where id='00000000-0000-4000-8000-00000000fe11'
      and role='scholar' and verification_status='email_pending') then
    raise exception 'Expected the signup trigger to create a pending Scholar';
  end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000fe11';
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000fe11","email":"profile-return@example.invalid"}';
do $$
declare
  confirmed record;
begin
  for attempt in 1..2 loop
    select * into strict confirmed from public.initialize_playbook_profile('scholar');
    if confirmed.role is distinct from 'scholar'
       or confirmed.profile_mode is distinct from 'scholar'
       or confirmed.verification_status is distinct from 'email_confirmed'
       or confirmed.onboarding_completed is distinct from false then
      raise exception 'Profile confirmation did not preserve the selected role and onboarding state';
    end if;
  end loop;
  begin
    perform public.initialize_playbook_profile('mentor');
    raise exception 'Returning callback changed a durable role';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;
do $$
begin
  if not exists (select from public.profiles
    where id='00000000-0000-4000-8000-00000000fe11' and role='scholar'
      and username='profile_return_fe11' and verification_status='email_confirmed') then
    raise exception 'Returning callback did not preserve the existing profile';
  end if;
end $$;
\echo 'Profile callback PASS: triggered signup, confirmation, repeat confirmation and mismatched role denial.'
