alter table public.support_directory_profiles
  add column mentor_goals text[] not null default '{}'
    check (mentor_goals <@ array['academic_planning', 'career_exploration', 'application_preparation']),
  add column mentor_modalities text[] not null default '{}'
    check (mentor_modalities <@ array['virtual', 'in_person']);

-- A directory profile needs a new explicit fit choice after publication is withdrawn.
create function private.clear_unpublished_mentor_fit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.searchable is not true then
    new.mentor_goals := '{}';
    new.mentor_modalities := '{}';
  end if;
  return new;
end;
$$;

revoke all on function private.clear_unpublished_mentor_fit() from public, anon, authenticated;

create trigger clear_unpublished_mentor_fit
before insert or update on public.support_directory_profiles
for each row execute function private.clear_unpublished_mentor_fit();

create function public.set_mentor_directory_fit(goals text[], modalities text[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if goals is null or modalities is null
     or not (goals <@ array['academic_planning', 'career_exploration', 'application_preparation'])
     or not (modalities <@ array['virtual', 'in_person']) then
    raise exception 'Invalid mentor fit options' using errcode = '22023';
  end if;

  update public.support_directory_profiles
     set mentor_goals = array(select distinct goal from unnest(goals) as g(goal) order by goal),
         mentor_modalities = array(select distinct modality from unnest(modalities) as m(modality) order by modality)
   where user_id = (select auth.uid())
     and searchable is true;
  return found;
end;
$$;

revoke all on function public.set_mentor_directory_fit(text[], text[]) from public, anon, authenticated;
grant execute on function public.set_mentor_directory_fit(text[], text[]) to authenticated;
