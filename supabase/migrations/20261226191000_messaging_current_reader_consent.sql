-- Keep aggregate receipts scoped to current readers. The participant row
-- records a historical action and cannot by itself establish present consent.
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
              or (r.supporter_id is null and exists (
                select 1 from auth.users u
                where u.id=p.user_id
                  and r.supporter_email is not null
                  and nullif(r.supporter_email,'') is not null
                  and lower(u.email)=lower(r.supporter_email)
              ))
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
            and private.supervised_group_allows(c.group_id,p.user_id,'contact')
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
revoke all on function public.get_governed_message_read_receipts(uuid) from public,anon,authenticated;
grant execute on function public.get_governed_message_read_receipts(uuid) to authenticated;
