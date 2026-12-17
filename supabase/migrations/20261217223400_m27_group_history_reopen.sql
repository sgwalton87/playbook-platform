-- Keep revoked group history hidden until the viewer explicitly reopens the group.
alter table public.user_blocks alter column created_at set default clock_timestamp();

create table private.group_message_block_intervals (
  id bigint generated always as identity primary key,
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_user_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null
);
create index group_message_block_intervals_blocker_idx
  on private.group_message_block_intervals(blocker_id, blocked_user_id);
create index group_message_block_intervals_blocked_idx
  on private.group_message_block_intervals(blocked_user_id, blocker_id);

create table private.group_message_history_reopens (
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.pbos_conversations(id) on delete cascade,
  interval_id bigint not null references private.group_message_block_intervals(id) on delete cascade,
  primary key (viewer_id, conversation_id, interval_id)
);
create index group_message_history_reopens_conversation_idx
  on private.group_message_history_reopens(conversation_id);
create index group_message_history_reopens_interval_idx
  on private.group_message_history_reopens(interval_id);
alter table private.group_message_block_intervals enable row level security;
alter table private.group_message_history_reopens enable row level security;
revoke all on private.group_message_block_intervals, private.group_message_history_reopens
  from public, anon, authenticated;

create function private.record_ended_group_message_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A profile deletion already removes its associated history.
  if exists (select 1 from public.profiles where id = old.blocker_id)
     and exists (select 1 from public.profiles where id = old.blocked_user_id) then
    insert into private.group_message_block_intervals(blocker_id, blocked_user_id, started_at, ended_at)
    values (old.blocker_id, old.blocked_user_id, old.created_at, clock_timestamp());
  end if;
  return null;
end;
$$;
revoke all on function private.record_ended_group_message_block() from public, anon, authenticated;
create trigger record_ended_group_message_block
after delete on public.user_blocks
for each row execute function private.record_ended_group_message_block();

-- The client can submit created_at. Use a server timestamp for new group rows.
alter table public.pbos_messages add column group_recorded_at timestamptz;
create function private.stamp_group_message()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.group_recorded_at := null;
  if exists (
    select 1 from public.pbos_conversations
    where id = new.conversation_id and conversation_kind = 'group'
  ) then
    new.group_recorded_at := clock_timestamp();
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_group_message() from public, anon, authenticated;
create trigger stamp_group_message
before insert on public.pbos_messages
for each row execute function private.stamp_group_message();

create function private.pbos_group_message_visible(
  p_conversation_id uuid,
  p_author_id uuid,
  p_recorded_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.pbos_group_author_visible(p_conversation_id, p_author_id)
    and not exists (
      select 1
      from private.group_message_block_intervals i
      join public.pbos_conversations c on c.id = p_conversation_id and c.conversation_kind = 'group'
      where ((i.blocker_id = (select auth.uid()) and i.blocked_user_id = p_author_id)
          or (i.blocked_user_id = (select auth.uid()) and i.blocker_id = p_author_id))
        and (
          p_recorded_at between i.started_at and i.ended_at
          or not exists (
            select 1 from private.group_message_history_reopens r
            where r.viewer_id = (select auth.uid()) and r.conversation_id = p_conversation_id
              and r.interval_id = i.id
          )
        )
    );
$$;
revoke all on function private.pbos_group_message_visible(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.pbos_group_message_visible(uuid, uuid, timestamptz) to authenticated;

create function public.reopen_group_message_history(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer_id uuid := auth.uid();
  target_group_id uuid;
begin
  select c.group_id into target_group_id
  from public.pbos_conversations c
  where c.id = p_conversation_id and c.conversation_kind = 'group' and c.status = 'ACTIVE';
  if viewer_id is null or target_group_id is null
     or not private.pbos_user_has_active_conversation_access(p_conversation_id, viewer_id) then
    raise exception 'Current group membership required.' using errcode = '42501';
  end if;

  insert into private.group_message_history_reopens(viewer_id, conversation_id, interval_id)
  select viewer_id, p_conversation_id, i.id
  from private.group_message_block_intervals i
  where (i.blocker_id = viewer_id or i.blocked_user_id = viewer_id)
    and not private.user_block_exists(i.blocker_id, i.blocked_user_id)
    and exists (
      select 1 from public.pbos_messages m
      where m.conversation_id = p_conversation_id
        and m.sender_id = case when i.blocker_id = viewer_id then i.blocked_user_id else i.blocker_id end
    )
  on conflict do nothing;
end;
$$;
revoke all on function public.reopen_group_message_history(uuid) from public, anon, authenticated;
grant execute on function public.reopen_group_message_history(uuid) to authenticated;

alter policy "Governed participants view messages" on public.pbos_messages
using (
  private.pbos_user_has_active_conversation_access(conversation_id,(select auth.uid()))
  and private.pbos_group_message_visible(conversation_id,sender_id,coalesce(group_recorded_at,created_at))
);

-- The existing Storage read policy also requires visible attachment metadata.
alter policy "Current participants view message attachments" on public.pbos_message_attachments
using (
  private.pbos_user_has_active_conversation_access(conversation_id,(select auth.uid()))
  and private.pbos_group_author_visible(conversation_id,uploader_id)
  and (
    (
      message_id is null
      and (
        uploader_id = (select auth.uid())
        or not exists (
          select 1 from public.pbos_conversations c
          where c.id = pbos_message_attachments.conversation_id and c.conversation_kind = 'group'
        )
      )
    )
    or exists (
      select 1 from public.pbos_messages m
      where m.id=pbos_message_attachments.message_id
        and m.conversation_id=pbos_message_attachments.conversation_id
    )
  )
);

-- Reporting uses a definer to update moderation state and returns the message.
-- Apply the same visibility check before returning or modifying a hidden row.
create or replace function public.report_governed_message(
  p_message_id uuid,
  p_conversation_id uuid
)
returns public.pbos_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  target public.pbos_messages;
begin
  if actor_id is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if p_message_id is null or p_conversation_id is null then
    raise exception 'Message and conversation IDs are required.' using errcode='22023';
  end if;
  if not private.pbos_user_has_active_conversation_access(p_conversation_id, actor_id) then
    raise exception 'Current conversation authority required.' using errcode='42501';
  end if;

  select * into target
  from public.pbos_messages
  where id = p_message_id
    and conversation_id = p_conversation_id
    and private.pbos_group_message_visible(conversation_id,sender_id,coalesce(group_recorded_at,created_at));

  if not found then
    raise exception 'Message not found in conversation.' using errcode='P0002';
  end if;

  update public.pbos_messages
  set moderation_state = 'REPORTED',
      reported_at = coalesce(reported_at, now())
  where id = p_message_id
  returning * into target;

  return target;
end;
$$;

-- The aggregate receipt projection is a definer and cannot rely on table RLS.
create or replace function public.get_governed_message_read_receipts(p_conversation_id uuid)
returns table(message_id uuid, read_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if p_conversation_id is null then
    raise exception 'Conversation ID is required.' using errcode='22023';
  end if;
  if not private.pbos_user_has_active_conversation_access(p_conversation_id, actor_id) then
    raise exception 'Current conversation authority required.' using errcode='42501';
  end if;

  return query
  select m.id,
    count(p.user_id) filter (
      where p.user_id <> m.sender_id
        and p.last_read_at is not null
        and p.last_read_at >= m.created_at
        and (
          (
            c.conversation_kind='support'
            and r.status='active'
            and (
              p.user_id=c.scholar_id
              or p.user_id=r.supporter_id
              or exists (
                select 1 from auth.users u
                where u.id=p.user_id
                  and r.supporter_email is not null
                  and lower(u.email)=lower(r.supporter_email)
              )
            )
          )
          or
          (
            c.conversation_kind='network'
            and p.user_id in (c.network_peer_a_id,c.network_peer_b_id)
            and exists (
              select 1 from public.user_connections uc
              where (uc.user_id=c.network_peer_a_id and uc.connected_user_id=c.network_peer_b_id)
                 or (uc.user_id=c.network_peer_b_id and uc.connected_user_id=c.network_peer_a_id)
            )
          )
          or
          (
            c.conversation_kind='group'
            and not private.user_block_exists(m.sender_id,p.user_id)
            and not private.user_block_exists(actor_id,p.user_id)
            and not exists (
              select 1 from private.group_message_block_intervals i
              where ((i.blocker_id=p.user_id and i.blocked_user_id=m.sender_id)
                  or (i.blocked_user_id=p.user_id and i.blocker_id=m.sender_id))
                and (
                  coalesce(m.group_recorded_at,m.created_at) between i.started_at and i.ended_at
                  or not exists (
                    select 1 from private.group_message_history_reopens h
                    where h.viewer_id=p.user_id and h.conversation_id=m.conversation_id
                      and h.interval_id=i.id
                  )
                )
            )
            and exists (
              select 1 from public.group_members gm
              where gm.group_id=c.group_id and gm.profile_id=p.user_id
            )
          )
        )
    )::bigint as read_count
  from public.pbos_messages m
  join public.pbos_conversations c on c.id=m.conversation_id
  left join public.support_relationships r
    on c.conversation_kind='support' and r.id=c.relationship_id
  left join public.pbos_conversation_participants p
    on p.conversation_id=m.conversation_id
  where m.conversation_id=p_conversation_id
    and private.pbos_group_message_visible(m.conversation_id,m.sender_id,coalesce(m.group_recorded_at,m.created_at))
  group by m.id,m.created_at,m.sender_id
  order by m.created_at,m.id;
end;
$$;
