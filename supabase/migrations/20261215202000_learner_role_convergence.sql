-- Bring installations with legacy role normalization back to the same stored
-- learner predicate as a clean replay. Preserve the function identity and ACL.
-- Only replace the existing private helper. Never create a new privileged entry.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc
    where oid = to_regprocedure('private.current_user_is_onboarded_learner()')
      and prosecdef and prorettype = 'boolean'::regtype
      and has_function_privilege('authenticated', oid, 'EXECUTE')
      and not has_function_privilege('anon', oid, 'EXECUTE')
  ) then
    raise exception 'Review the existing private learner helper and grants before proceeding';
  end if;
end;
$$;

create or replace function private.current_user_is_onboarded_learner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles
     where id = auth.uid()
       and coalesce(profile_mode, role) in ('scholar', 'scholar-athlete', 'transition-youth')
       and onboarding_completed is true
  );
$$;
