-- Qualify profile columns that share names with the table return values.
-- Preserve the original function signature, privileges, role checks and search path.
create or replace function private.initialize_playbook_profile(desired_role text)
returns table (
  role text,
  profile_mode text,
  verification_status text,
  onboarding_completed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  authenticated_user_id uuid := auth.uid();
  authenticated_email text := nullif(trim(coalesce(auth.jwt() ->> 'email', '')), '');
  normalized_role text := private.normalize_playbook_profile_role(desired_role);
  existing_role text;
begin
  if authenticated_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if normalized_role is null then
    raise exception 'Unsupported Playbook role.' using errcode = '22023';
  end if;

  select private.normalize_playbook_profile_role(
           coalesce(p.profile_mode, p.role, p.requested_role)
         )
    into existing_role
    from public.profiles p
   where p.id = authenticated_user_id;

  if found then
    if existing_role is null or existing_role <> normalized_role then
      raise exception 'Existing durable Playbook role does not match requested role.' using errcode = '42501';
    end if;

    update public.profiles as p
       set email = coalesce(p.email, authenticated_email),
           verification_status = case
             when p.verification_status is null
               or p.verification_status in ('email_pending', 'email_confirmed')
             then 'email_confirmed'
             else p.verification_status
           end,
           updated_at = now()
     where p.id = authenticated_user_id;
  else
    insert into public.profiles (
      id,
      email,
      role,
      profile_mode,
      requested_role,
      verification_status,
      onboarding_completed,
      onboarding_completed_at,
      updated_at
    ) values (
      authenticated_user_id,
      authenticated_email,
      normalized_role,
      normalized_role,
      normalized_role,
      'email_confirmed',
      false,
      null,
      now()
    );
  end if;

  return query
    select p.role, p.profile_mode, p.verification_status, p.onboarding_completed
      from public.profiles p
     where p.id = authenticated_user_id;
end;
$$;
