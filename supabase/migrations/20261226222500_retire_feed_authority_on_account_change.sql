-- An account transition must not make an old public binding current again.
-- Preserve decision history and withdrawal timestamps. No new issuer or grant.
create function private.retire_feed_authority_on_account_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.feed_public_authority
     set revoked_at = statement_timestamp()
   where actor = new.id and revoked_at is null;
  return new;
end;
$$;
revoke all on function private.retire_feed_authority_on_account_change()
  from public, anon, authenticated, service_role;

create trigger retire_feed_authority_on_account_change
after update of is_active, is_admin, onboarding_completed, role, profile_mode on public.profiles
for each row when (
  row(old.is_active,old.is_admin,old.onboarding_completed,old.role,old.profile_mode)
  is distinct from row(new.is_active,new.is_admin,new.onboarding_completed,new.role,new.profile_mode)
) execute function private.retire_feed_authority_on_account_change();

-- Also deny staff and unresolved profile states already present at adoption.
create or replace function private.current_feed_public_decision(person uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select a.decision_id
  from private.feed_public_authority a join public.profiles p on p.id=a.actor
  where a.actor=person and p.is_active is true and p.onboarding_completed is true
    and p.is_admin is false
    and private.active_onboarding_pathway(p) = a.actor_role
    and a.actor_role=coalesce(p.profile_mode::text,p.role::text)
    and a.age_band='adult' and a.verified_at <= statement_timestamp()
    and a.public_scope_verified_at <= statement_timestamp()
    and a.public_consent_at <= statement_timestamp()
    and a.valid_until > statement_timestamp() and a.revoked_at is null
$$;
revoke all on function private.current_feed_public_decision(uuid)
  from public, anon, authenticated, service_role;
