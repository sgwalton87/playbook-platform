-- Match the Office gate on every verification request, including existing sessions.
-- Preserve the shared operator rules for unrelated workflows.
create or replace function private.current_user_is_verification_reviewer()
returns boolean language sql stable security definer
set search_path = ''
as $$
  select private.current_user_is_platform_operator() is true and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active is true
  );
$$;

revoke execute on function private.current_user_is_verification_reviewer()
  from public, anon, authenticated;
