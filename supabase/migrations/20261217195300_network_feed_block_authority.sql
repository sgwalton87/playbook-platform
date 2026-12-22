-- Apply the existing bidirectional block to Network and Feed read/write boundaries.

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
  ), eligible as (
    select p.*
    from public.profiles p
    cross join actor a
    where a.id is not null
      and p.id<>a.id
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

create or replace function private.send_connection_request(
  requested_recipient_id uuid,
  requested_message text default null
)
returns table(request_id uuid,request_status text)
language plpgsql
security definer
set search_path=''
as $$
declare
  actor_id uuid := auth.uid();
  existing public.connection_requests%rowtype;
  saved public.connection_requests%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if requested_recipient_id is null or requested_recipient_id = actor_id then
    raise exception 'A different recipient is required.' using errcode='22023';
  end if;
  if private.user_block_exists(actor_id,requested_recipient_id) then
    raise exception 'Recipient is not available for Network discovery.' using errcode='42501';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id=requested_recipient_id
      and p.profile_visibility='public'
      and exists (
        select 1
        from public.public_profile_publication_consents c
        where c.scholar_id=p.id
          and c.consent_version='public-profile-v1'
          and c.revoked_at is null
      )
  ) then
    raise exception 'Recipient is not available for Network discovery.' using errcode='42501';
  end if;
  if exists (
    select 1 from public.user_connections c
    where (c.user_id=actor_id and c.connected_user_id=requested_recipient_id)
       or (c.user_id=requested_recipient_id and c.connected_user_id=actor_id)
  ) then
    raise exception 'You are already connected.' using errcode='23505';
  end if;
  if exists (
    select 1 from public.connection_requests r
    where r.requester_id=requested_recipient_id
      and r.recipient_id=actor_id
      and r.status='pending'
  ) then
    raise exception 'This person already sent you a connection request. Respond to the incoming request instead.' using errcode='23505';
  end if;

  select * into existing
  from public.connection_requests r
  where r.requester_id=actor_id and r.recipient_id=requested_recipient_id
  for update;

  if existing.id is not null then
    if existing.status='pending' then
      return query select existing.id,existing.status;
      return;
    end if;
    if existing.status='accepted' then
      raise exception 'This request is already accepted.' using errcode='23505';
    end if;
    update public.connection_requests
       set status='pending',
           message=nullif(left(trim(coalesce(requested_message,'')),1000),''),
           created_at=now(),
           responded_at=null
     where id=existing.id
     returning * into saved;
  else
    insert into public.connection_requests(requester_id,recipient_id,status,message,created_at,responded_at)
    values(actor_id,requested_recipient_id,'pending',nullif(left(trim(coalesce(requested_message,'')),1000),''),now(),null)
    returning * into saved;
  end if;

  return query select saved.id,saved.status;
end;
$$;

create or replace function private.respond_to_connection_request(
  requested_request_id uuid,
  requested_decision text
)
returns table(request_id uuid,request_status text)
language plpgsql
security definer
set search_path=''
as $$
declare
  actor_id uuid := auth.uid();
  target public.connection_requests%rowtype;
  normalized_decision text := lower(trim(coalesce(requested_decision,'')));
begin
  if actor_id is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if normalized_decision not in ('accepted','declined') then
    raise exception 'Decision must be accepted or declined.' using errcode='22023';
  end if;

  select * into target
  from public.connection_requests r
  where r.id=requested_request_id
  for update;

  if target.id is null then
    raise exception 'Connection request not found.' using errcode='P0002';
  end if;
  if target.recipient_id <> actor_id then
    raise exception 'Only the recipient may respond to this request.' using errcode='42501';
  end if;
  if target.status <> 'pending' then
    raise exception 'Only a pending request may be answered.' using errcode='22023';
  end if;

  if normalized_decision='accepted' and private.user_block_exists(actor_id,target.requester_id) then
    raise exception 'This connection request can no longer be accepted.' using errcode='42501';
  end if;

  update public.connection_requests
     set status=normalized_decision,
         responded_at=now()
   where id=target.id;

  if normalized_decision='accepted' then
    insert into public.user_connections(user_id,connected_user_id,created_at)
    values(target.requester_id,target.recipient_id,now())
    on conflict(user_id,connected_user_id) do nothing;

    insert into public.user_connections(user_id,connected_user_id,created_at)
    values(target.recipient_id,target.requester_id,now())
    on conflict(user_id,connected_user_id) do nothing;
  end if;

  return query select target.id,normalized_decision;
end;
$$;

-- Restrict the current reply projection by the author as well as the parent.
-- The private helper fixes the viewer to their own session.
create function private.can_read_feed_reply_author(author_id uuid)
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select auth.uid() is not null
    and not private.user_block_exists(auth.uid(),author_id);
$$;

revoke all on function private.can_read_feed_reply_author(uuid) from public,anon,authenticated;
grant execute on function private.can_read_feed_reply_author(uuid) to authenticated;

alter policy feed_comments_select_visible_post
on public.feed_post_comments
using (
  private.can_read_feed_reply_author(user_id)
  and exists (
    select 1
    from public.feed_posts fp
    where fp.id=feed_post_comments.post_id
      and (fp.visibility='public' or fp.user_id=(select auth.uid()))
  )
);
