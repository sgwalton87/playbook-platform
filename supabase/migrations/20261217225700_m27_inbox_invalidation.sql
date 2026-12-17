-- A viewer gets an opaque signal to discard cached group content.
create table public.group_inbox_invalidations (
  viewer_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1
);
alter table public.group_inbox_invalidations enable row level security;
revoke all on public.group_inbox_invalidations from public, anon, authenticated;
grant select on public.group_inbox_invalidations to authenticated;
create policy "Viewers read their own group inbox invalidation"
  on public.group_inbox_invalidations for select to authenticated
  using (viewer_id = (select auth.uid()));

create function private.invalidate_group_inboxes(viewers uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.group_inbox_invalidations as signal(viewer_id)
  select u.id from auth.users u where u.id = any(viewers) order by u.id
  on conflict (viewer_id) do update set revision = signal.revision + 1;
$$;
revoke all on function private.invalidate_group_inboxes(uuid[]) from public, anon, authenticated;

create function private.signal_group_inbox_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.invalidate_group_inboxes(array[new.blocker_id,new.blocked_user_id]);
  else
    perform private.invalidate_group_inboxes(array[old.blocker_id,old.blocked_user_id]);
  end if;
  return null;
end;
$$;
revoke all on function private.signal_group_inbox_block() from public, anon, authenticated;
create trigger signal_group_inbox_block
after insert or delete on public.user_blocks
for each row execute function private.signal_group_inbox_block();

create function private.signal_group_inbox_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.invalidate_group_inboxes(array[new.profile_id]);
  elsif tg_op = 'DELETE' then
    perform private.invalidate_group_inboxes(array[old.profile_id]);
  else
    perform private.invalidate_group_inboxes(array[old.profile_id,new.profile_id]);
  end if;
  return null;
end;
$$;
revoke all on function private.signal_group_inbox_membership() from public, anon, authenticated;
create trigger signal_group_inbox_membership
after insert or delete or update of group_id,profile_id on public.group_members
for each row execute function private.signal_group_inbox_membership();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.group_inbox_invalidations;
  end if;
end;
$$;
