-- A block in either direction withdraws the directory projection for that pair.
-- Keep the general pair predicate private and bind the viewer to this session.
create function private.can_view_support_directory_profile(profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and not private.user_block_exists(auth.uid(), profile_id);
$$;

revoke all on function private.can_view_support_directory_profile(uuid)
  from public, anon, authenticated;
grant execute on function private.can_view_support_directory_profile(uuid)
  to authenticated;

alter policy "Read searchable directory"
  on public.support_directory_profiles
  using (
    user_id = (select auth.uid())
    or (searchable is true and private.can_view_support_directory_profile(user_id))
  );
