-- Keep active group membership and apply a bilateral user block to each content read.
create or replace function private.pbos_group_author_visible(
  p_conversation_id uuid,
  p_author_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1
      from public.pbos_conversations c
      where c.id=p_conversation_id
        and (
          c.conversation_kind<>'group'
          or (
            private.is_group_member(c.group_id)
            and not private.user_block_exists((select auth.uid()),p_author_id)
          )
        )
    );
$$;
revoke all on function private.pbos_group_author_visible(uuid,uuid)
  from public,anon,authenticated;
grant execute on function private.pbos_group_author_visible(uuid,uuid) to authenticated;

alter policy "Governed participants view messages" on public.pbos_messages
using (
  private.pbos_user_has_active_conversation_access(conversation_id,(select auth.uid()))
  and private.pbos_group_author_visible(conversation_id,sender_id)
);

-- The existing Storage read policy also requires visible attachment metadata.
alter policy "Current participants view message attachments" on public.pbos_message_attachments
using (
  private.pbos_user_has_active_conversation_access(conversation_id,(select auth.uid()))
  and private.pbos_group_author_visible(conversation_id,uploader_id)
  and (
    message_id is null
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
    and private.pbos_group_author_visible(conversation_id,sender_id);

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
    and private.pbos_group_author_visible(m.conversation_id,m.sender_id)
  group by m.id,m.created_at,m.sender_id
  order by m.created_at,m.id;
end;
$$;
