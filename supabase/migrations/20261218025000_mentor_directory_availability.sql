alter table public.support_directory_profiles
  add column mentor_availability text
    check (mentor_availability in ('open', 'at_capacity'));

-- The owner can update only this field on an already searchable profile.
-- Existing publication, visibility, and direct-write policies remain in force.
create function public.set_mentor_directory_availability(availability text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if availability is not null and availability not in ('open', 'at_capacity') then
    raise exception 'Invalid mentor directory availability' using errcode = '22023';
  end if;

  update public.support_directory_profiles
     set mentor_availability = availability
   where user_id = (select auth.uid())
     and searchable is true;
  return found;
end;
$$;

revoke all on function public.set_mentor_directory_availability(text) from public, anon, authenticated;
grant execute on function public.set_mentor_directory_availability(text) to authenticated;
