create or replace function private.pbos_user_has_active_conversation_access(
  p_conversation_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.pbos_conversations c
    left join public.support_relationships r
      on c.conversation_kind='support' and r.id=c.relationship_id
    where c.id=p_conversation_id
      and c.status='ACTIVE'
      and (
        (
          c.conversation_kind='support'
          and r.scholar_id=c.scholar_id
          and r.status='active' and r.ended_at is null
          and (r.permissions @> '["support_tasks"]'::jsonb or r.permissions @> '["messaging"]'::jsonb)
          and (
            c.scholar_id=p_user_id
            or r.supporter_id=p_user_id
            or (
              r.supporter_id is null and nullif(r.supporter_email,'') is not null
              and lower(r.supporter_email)=lower(coalesce((select auth.jwt()) ->> 'email',''))
            )
          )
        )
        or
        (
          c.conversation_kind='network'
          and p_user_id in (c.network_peer_a_id,c.network_peer_b_id)
          and exists (
            select 1 from public.user_connections uc
            where (uc.user_id=c.network_peer_a_id and uc.connected_user_id=c.network_peer_b_id)
               or (uc.user_id=c.network_peer_b_id and uc.connected_user_id=c.network_peer_a_id)
          )
        )
        or
        (
          c.conversation_kind='group'
          and exists (
            select 1 from public.group_members gm
            where gm.group_id=c.group_id and gm.profile_id=p_user_id
          )
        )
      )
  );
$$;

-- Preserve the group and network paths above and the Scholar's own application history.
revoke all on function private.pbos_user_has_active_conversation_access(uuid,uuid) from public,anon;
grant execute on function private.pbos_user_has_active_conversation_access(uuid,uuid) to authenticated;

alter policy "Governed actors create conversations" on public.pbos_conversations
with check (
  conversation_kind='support' and created_by=(select auth.uid())
  and exists (
    select 1 from public.support_relationships r
    where r.id=pbos_conversations.relationship_id and r.scholar_id=pbos_conversations.scholar_id
      and r.status='active' and r.ended_at is null and r.permissions @> '["support_tasks"]'::jsonb
      and (r.scholar_id=(select auth.uid()) or r.supporter_id=(select auth.uid())
        or (r.supporter_id is null and nullif(r.supporter_email,'') is not null
          and lower(r.supporter_email)=lower((select auth.jwt())->>'email')))
  )
);

alter policy "Authorized supporters view application support requests" on public.application_support_requests
using (
  exists (
    select 1 from public.support_relationships r
    where r.id=application_support_requests.support_relationship_id
      and r.scholar_id=application_support_requests.scholar_id
      and r.status='active' and r.ended_at is null and r.permissions @> '["support_tasks"]'::jsonb
      and (r.supporter_id=(select auth.uid()) or (r.supporter_id is null
        and nullif(r.supporter_email,'') is not null and lower(r.supporter_email)=lower((select auth.jwt())->>'email')))
  )
);
