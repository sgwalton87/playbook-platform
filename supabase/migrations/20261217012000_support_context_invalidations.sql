-- Notify a supporter to discard cached identities without publishing relationship data.
create table public.support_context_invalidations (
  id uuid primary key default gen_random_uuid(),
  supporter_id uuid not null unique references auth.users(id) on delete cascade,
  revision bigint not null default 1
);

alter table public.support_context_invalidations enable row level security;
revoke all on public.support_context_invalidations from public, anon, authenticated;
grant select on public.support_context_invalidations to authenticated;

create policy "Supporters can read their own context invalidation"
  on public.support_context_invalidations for select to authenticated
  using (supporter_id = (select auth.uid()));

create function private.signal_support_context_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_supporter uuid;
  new_supporter uuid;
begin
  if tg_op <> 'INSERT' then
    old_supporter := old.supporter_id;
  end if;
  if tg_op <> 'DELETE' then
    new_supporter := new.supporter_id;
  end if;

  insert into public.support_context_invalidations as signal (supporter_id)
  select distinct id from unnest(array[old_supporter, new_supporter]) as supporter(id)
  where id is not null and exists (select 1 from auth.users u where u.id = supporter.id)
  order by id
  on conflict (supporter_id) do update set revision = signal.revision + 1;
  return null;
end;
$$;
revoke all on function private.signal_support_context_change() from public, anon, authenticated;

create trigger signal_support_context_change
after insert or update or delete on public.support_relationships
for each row execute function private.signal_support_context_change();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.support_context_invalidations;
  end if;
end;
$$;
