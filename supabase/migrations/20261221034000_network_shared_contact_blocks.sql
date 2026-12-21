-- Apply after supervised group consent and the mutual-count block migration.
-- Preserve both RPC contracts and existing grants. Never remove an underlying connection.

create or replace function private.get_network_mutual_connection_counts(requested_ids uuid[])
returns table(member_id uuid, mutual_count bigint)
language sql
stable
security definer
set search_path=''
as $$
  with actor as (
    select auth.uid() as id
  ), requested as (
    select distinct unnest(requested_ids) as member_id
    where cardinality(requested_ids) between 1 and 100
  ), eligible as (
    select r.member_id
    from requested r
    cross join actor a
    where a.id is not null
      and r.member_id <> a.id
      and not private.user_block_exists(a.id,r.member_id)
      and (
        exists (
          select 1
          from public.profiles p
          where p.id=r.member_id
            and p.profile_visibility='public'
            and exists (
              select 1
              from public.public_profile_publication_consents c
              where c.scholar_id=p.id
                and c.consent_version='public-profile-v1'
                and c.revoked_at is null
            )
        )
        or private.can_resolve_network_identity(r.member_id)
      )
  ), actor_edges as (
    select c.connected_user_id
    from public.user_connections c
    cross join actor a
    where c.user_id=a.id
      and not private.user_block_exists(a.id,c.connected_user_id)
  )
  select
    e.member_id,
    count(distinct target_edge.connected_user_id)::bigint as mutual_count
  from eligible e
  left join public.user_connections target_edge
    on target_edge.user_id=e.member_id
   and target_edge.connected_user_id in (select connected_user_id from actor_edges)
   and not private.user_block_exists(e.member_id,target_edge.connected_user_id)
  group by e.member_id
  order by e.member_id;
$$;

create or replace function private.get_network_suggested_users(result_limit integer default 12)
returns table(
  id uuid,
  username text,
  full_name text,
  first_name text,
  last_name text,
  role text,
  avatar_url text,
  school text,
  sport text,
  mutual_count bigint
)
language sql
stable
security definer
set search_path=''
as $$
  with actor as (
    select auth.uid() as id
  ), actor_edges as (
    select c.connected_user_id
    from public.user_connections c
    cross join actor a
    where c.user_id=a.id
      and not private.user_block_exists(a.id,c.connected_user_id)
  ), eligible as (
    select p.*
    from public.profiles p
    cross join actor a
    where a.id is not null
      and p.id<>a.id
      and not private.is_supervised_group_participant(a.id)
      and not private.is_supervised_group_participant(p.id)
      and not private.user_block_exists(a.id,p.id)
      and p.profile_visibility='public'
      and exists (
        select 1
        from public.public_profile_publication_consents consent
        where consent.scholar_id=p.id
          and consent.consent_version='public-profile-v1'
          and consent.revoked_at is null
      )
      and not exists (
        select 1
        from public.user_connections c
        where (c.user_id=a.id and c.connected_user_id=p.id)
           or (c.user_id=p.id and c.connected_user_id=a.id)
      )
      and not exists (
        select 1
        from public.connection_requests r
        where r.status='pending'
          and ((r.requester_id=a.id and r.recipient_id=p.id)
            or (r.requester_id=p.id and r.recipient_id=a.id))
      )
  ), ranked as (
    select
      p.id,
      p.username,
      p.full_name,
      p.first_name,
      p.last_name,
      private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role)) as role,
      p.avatar_url,
      p.school,
      p.sport,
      count(distinct target_edge.connected_user_id)::bigint as mutual_count
    from eligible p
    join public.user_connections target_edge
      on target_edge.user_id=p.id
     and target_edge.connected_user_id in (select connected_user_id from actor_edges)
     and not private.user_block_exists(p.id,target_edge.connected_user_id)
    group by p.id,p.username,p.full_name,p.first_name,p.last_name,p.profile_mode,p.role,p.requested_role,p.avatar_url,p.school,p.sport
  )
  select r.id,r.username,r.full_name,r.first_name,r.last_name,r.role,r.avatar_url,r.school,r.sport,r.mutual_count
  from ranked r
  where r.mutual_count>0
  order by r.mutual_count desc,
    lower(coalesce(r.full_name,r.username,'')) asc,
    r.id asc
  limit least(greatest(coalesce(result_limit,12),1),24);
$$;
