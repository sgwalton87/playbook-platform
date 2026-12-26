-- CURRENT_ROLE is the PostgreSQL execution role, not the pathway saved on
-- the locked profile. Keep the public wrapper, privileges and lock unchanged.
create or replace function private.select_playbook_role(desired_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  authenticated_user_id uuid := auth.uid();
  normalized_role text := private.normalize_playbook_profile_role(desired_role);
  saved_pathway text;
  completed boolean;
begin
  if authenticated_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if normalized_role is null then
    raise exception 'Unsupported Playbook role.' using errcode = '22023';
  end if;

  select private.normalize_playbook_profile_role(
           coalesce(p.profile_mode, p.role, p.requested_role)
         ), coalesce(p.onboarding_completed, false)
    into saved_pathway, completed
    from public.profiles p
   where p.id = authenticated_user_id
   for update;

  if not found then
    raise exception 'A durable Playbook profile is required before role selection.' using errcode = 'P0002';
  end if;

  if completed and saved_pathway is distinct from normalized_role then
    raise exception 'Playbook role is locked after onboarding completion.' using errcode = '42501';
  end if;

  if saved_pathway is distinct from normalized_role then
    update public.profiles
       set role = normalized_role,
           profile_mode = normalized_role,
           requested_role = normalized_role,
           verification_status = 'email_confirmed',
           verification_requested_at = null,
           verification_expires_at = null,
           verified_at = null,
           verified_by = null,
           updated_at = now()
     where id = authenticated_user_id;
  end if;

  return normalized_role;
end;
$$;

revoke all on function private.select_playbook_role(text) from public, anon, authenticated;
grant execute on function private.select_playbook_role(text) to authenticated;
