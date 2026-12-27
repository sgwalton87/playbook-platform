-- Keep the null-safe transition predicate flat across pg_dump and pg_restore.
-- Row comparison expands to nested OR nodes before the first dump.
create or replace trigger retire_feed_authority_on_account_change
after update of is_active, is_admin, onboarding_completed, role, profile_mode on public.profiles
for each row when (
  old.is_active is distinct from new.is_active
  or old.is_admin is distinct from new.is_admin
  or old.onboarding_completed is distinct from new.onboarding_completed
  or old.role is distinct from new.role
  or old.profile_mode is distinct from new.profile_mode
) execute function private.retire_feed_authority_on_account_change();
