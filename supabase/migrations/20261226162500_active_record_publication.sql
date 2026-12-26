-- A public link remains bound to a currently active learner.
create or replace function private.record_publication_learner(owner_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = owner_id and p.is_active is true and p.onboarding_completed is true
      and lower(btrim(coalesce(p.role::text, ''))) not in ('admin','founder')
      and coalesce(p.profile_mode,p.role) in ('scholar','scholar-athlete','transition-youth')
      and (u.banned_until is null or u.banned_until <= now())
  );
$$;

-- Retire the previous consent on both sides of deactivation, including links
-- created before this guard. Re-enabling the account must not revive them.
create or replace function private.retire_record_publication_on_profile_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.record_publications p set revoked_at = now()
  where p.scholar_id = new.id and p.revoked_at is null and (
    (old.sport is distinct from new.sport and p.selection ?| array['sport','position'])
    or (old.position is distinct from new.position and p.selection ? 'position')
    or (old.profile_visibility is distinct from new.profile_visibility and exists (
      select 1 from private.record_publication_values v
      where v.scholar_id = new.id and v.field = 'display_name' and p.selection ? v.id::text
    ))
    or old.is_active is distinct from new.is_active
    or coalesce(old.profile_mode,old.role) is distinct from coalesce(new.profile_mode,new.role)
    or lower(btrim(coalesce(old.role::text, ''))) in ('admin','founder')
    or not private.record_publication_learner(new.id)
  );
  return new;
end;
$$;
create or replace trigger retire_record_publication_on_profile_change
  after update of is_active, sport, position, profile_visibility, onboarding_completed, profile_mode, role on public.profiles
  for each row execute function private.retire_record_publication_on_profile_change();
