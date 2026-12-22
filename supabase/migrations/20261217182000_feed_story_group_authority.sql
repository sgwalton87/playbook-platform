-- Purpose-bound Feed groups. Provisioning an approved group and steward is a
-- private database operation. Inbox and support memberships are never grants.
create table private.feed_story_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  steward_id uuid references public.profiles(id) on delete set null,
  authority_epoch uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  check (steward_id is not null or retired_at is not null)
);

create index feed_story_groups_by_steward on private.feed_story_groups (steward_id);

create function private.advance_feed_story_group_authority()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- The profile FK clears the steward on account deletion. Keep the retired
  -- group for existing receipts without transferring its authority.
  if old.steward_id is null then
    if new.steward_id is not null or new.retired_at is distinct from old.retired_at then
      raise exception 'A group retired on steward deletion cannot be reassigned or reopened'
        using errcode = '23514';
    end if;
  elsif new.steward_id is null then
    new.retired_at := coalesce(old.retired_at, now());
  end if;
  new.authority_epoch := gen_random_uuid();
  return new;
end;
$$;

create trigger advance_feed_story_group_authority
  before update of steward_id, retired_at on private.feed_story_groups
  for each row when (old.steward_id is distinct from new.steward_id or old.retired_at is distinct from new.retired_at)
  execute function private.advance_feed_story_group_authority();

create table private.feed_story_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references private.feed_story_groups(id),
  member_id uuid not null references public.profiles(id) on delete cascade,
  invited_at timestamptz not null default now(),
  joined_at timestamptz,
  ended_at timestamptz,
  publisher_grant uuid,
  check (publisher_grant is null or (joined_at is not null and ended_at is null))
);

create unique index feed_story_group_current_members
  on private.feed_story_group_members (group_id, member_id) where ended_at is null;
create index feed_story_group_members_by_profile
  on private.feed_story_group_members (member_id, group_id);

alter table private.feed_story_groups enable row level security;
alter table private.feed_story_group_members enable row level security;
revoke all on private.feed_story_groups, private.feed_story_group_members
  from public, anon, authenticated, service_role;

-- Eligibility loss ends the membership generation. A later role restoration
-- or automatic ban expiry cannot resurrect an old recipient/publisher grant.
create function private.end_ineligible_feed_story_memberships()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.record_publication_learner(new.id) then
    update private.feed_story_group_members m set ended_at=now(),publisher_grant=null
    where m.member_id=new.id and m.ended_at is null;
  end if;
  return new;
end;
$$;

create trigger end_feed_story_memberships_on_profile_change
  after update of role, profile_mode, onboarding_completed on public.profiles
  for each row execute function private.end_ineligible_feed_story_memberships();
create trigger end_feed_story_memberships_on_ban
  after update of banned_until on auth.users
  for each row when (old.banned_until is distinct from new.banned_until)
  execute function private.end_ineligible_feed_story_memberships();

alter table private.feed_record_stories drop constraint feed_record_stories_audience_check;
alter table private.feed_record_stories add constraint feed_record_stories_audience_check
  check (audience in ('only_me','friends','public','selected_groups'));

create function public.manage_feed_story_group_member(target_group uuid, target_member uuid, action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not private.has_active_feed_session() or actor = target_member then
    raise exception 'Current Feed group steward required' using errcode='42501';
  end if;
  perform 1 from private.feed_story_groups g
  where g.id=target_group and g.steward_id=actor and g.retired_at is null for update;
  if not found then raise exception 'Current Feed group steward required' using errcode='42501'; end if;

  case action
    when 'invite' then
      if not private.record_publication_learner(target_member) then
        raise exception 'Current Scholar required' using errcode='42501';
      end if;
      insert into private.feed_story_group_members(group_id,member_id) values(target_group,target_member)
        on conflict (group_id,member_id) where ended_at is null do nothing;
    when 'grant_publish' then
      if not private.record_publication_learner(target_member) then
        raise exception 'Current Scholar required' using errcode='42501';
      end if;
      update private.feed_story_group_members m set publisher_grant=coalesce(m.publisher_grant,gen_random_uuid())
      where m.group_id=target_group and m.member_id=target_member and m.joined_at is not null and m.ended_at is null;
      if not found then raise exception 'Member must opt in before publishing' using errcode='42501'; end if;
    when 'revoke_publish' then
      update private.feed_story_group_members m set publisher_grant=null
      where m.group_id=target_group and m.member_id=target_member and m.ended_at is null;
    when 'remove' then
      update private.feed_story_group_members m set ended_at=now(),publisher_grant=null
      where m.group_id=target_group and m.member_id=target_member and m.ended_at is null;
    else
      raise exception 'Unknown Feed group action' using errcode='22023';
  end case;
end;
$$;

create function public.respond_to_feed_story_group(target_membership uuid, accept_invitation boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not private.has_active_feed_session() or accept_invitation is null
    or (accept_invitation and not private.record_publication_learner(actor)) then
    raise exception 'Current Feed group member session required' using errcode='42501';
  end if;
  perform 1 from private.feed_story_groups g
  join private.feed_story_group_members m on m.group_id=g.id
  where m.id=target_membership and m.member_id=actor and (not accept_invitation or g.retired_at is null)
  for update of g;
  if not found then raise exception 'Feed group invitation unavailable' using errcode='42501'; end if;
  if accept_invitation then
    update private.feed_story_group_members m set joined_at=coalesce(m.joined_at,now())
    where m.id=target_membership and m.member_id=actor and m.ended_at is null;
    if not found then raise exception 'Feed group invitation unavailable' using errcode='42501'; end if;
  else
    update private.feed_story_group_members m set ended_at=now(),publisher_grant=null
    where m.id=target_membership and m.member_id=actor and m.ended_at is null;
  end if;
end;
$$;

create function public.list_my_feed_story_groups()
returns table (group_id uuid, membership_id uuid, name text, joined boolean, can_publish boolean)
language sql stable security definer set search_path = '' as $$
  select g.id,m.id,g.name,m.joined_at is not null,m.publisher_grant is not null
  from private.feed_story_group_members m
  join private.feed_story_groups g on g.id=m.group_id
  where m.member_id=auth.uid() and m.ended_at is null and g.retired_at is null
    and private.has_active_feed_session() and private.record_publication_learner(auth.uid())
  order by g.name,g.id;
$$;

create function private.feed_story_group_grants(author_id uuid, requested_groups uuid[])
returns table (group_id uuid, publisher_grant uuid, authority_epoch uuid)
language sql stable set search_path = '' as $$
  select g.id,m.publisher_grant,g.authority_epoch
  from private.feed_story_groups g
  join private.feed_story_group_members m on m.group_id=g.id
  where g.id=any(requested_groups) and g.retired_at is null and m.member_id=author_id
    and m.joined_at is not null and m.ended_at is null and m.publisher_grant is not null;
$$;

create function private.feed_record_consent_scope(owner_id uuid, requested_fields uuid[], requested_audience text, requested_groups uuid[])
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  projection jsonb;
  grants jsonb;
  eligible jsonb;
begin
  if requested_audience is distinct from 'selected_groups' then
    if requested_groups is distinct from '{}'::uuid[] then return null; end if;
    return private.feed_record_scope(owner_id,requested_fields,requested_audience);
  end if;
  if requested_groups is null or cardinality(requested_groups) not between 1 and 10 then return null; end if;
  projection := private.feed_record_scope(owner_id,requested_fields,'only_me');
  if projection is null then return null; end if;
  select jsonb_agg(to_jsonb(g) order by g.group_id) into grants
  from private.feed_story_group_grants(owner_id,requested_groups) g;
  -- Duplicates, nulls and requested groups without an active publisher grant fail closed.
  if grants is null or jsonb_array_length(grants) <> cardinality(requested_groups) then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'group_id',m.group_id, 'member_id',m.member_id, 'membership_id',m.id, 'block_epoch',e.epoch
  ) order by m.group_id,m.id),'[]'::jsonb) into eligible
  from private.feed_story_group_members m
  left join private.feed_record_block_epochs e on e.first_user=least(owner_id,m.member_id)
    and e.second_user=greatest(owner_id,m.member_id)
  where m.group_id=any(requested_groups) and m.joined_at is not null and m.ended_at is null
    and m.member_id<>owner_id and private.record_publication_learner(m.member_id)
    and not private.user_block_exists(owner_id,m.member_id);

  return projection || jsonb_build_object('audience',requested_audience,'group_grants',grants,'group_recipients',eligible);
end;
$$;

create function private.can_read_selected_group_story(author_id uuid, viewer_id uuid, scope jsonb)
returns boolean language sql stable set search_path = '' as $$
  select private.record_publication_learner(viewer_id) and not private.user_block_exists(author_id,viewer_id)
    and exists (
      select 1
      from jsonb_to_recordset(scope->'group_recipients') r(group_id uuid, member_id uuid, membership_id uuid, block_epoch uuid)
      join jsonb_to_recordset(scope->'group_grants') g(group_id uuid, publisher_grant uuid, authority_epoch uuid) using (group_id)
      join private.feed_story_groups fg on fg.id=r.group_id and fg.retired_at is null and fg.authority_epoch=g.authority_epoch
      join private.feed_story_group_members author on author.group_id=r.group_id and author.member_id=author_id
        and author.joined_at is not null and author.ended_at is null and author.publisher_grant=g.publisher_grant
      join private.feed_story_group_members viewer on viewer.id=r.membership_id
        and viewer.group_id=r.group_id and viewer.member_id=viewer_id and viewer.joined_at is not null and viewer.ended_at is null
      left join private.feed_record_block_epochs e on e.first_user=least(author_id,viewer_id)
        and e.second_user=greatest(author_id,viewer_id)
      where r.member_id=viewer_id and r.block_epoch is not distinct from e.epoch
    );
$$;

revoke all on function public.manage_feed_story_group_member(uuid,uuid,text),
  public.respond_to_feed_story_group(uuid,boolean), public.list_my_feed_story_groups(),
  private.feed_story_group_grants(uuid,uuid[]), private.feed_record_consent_scope(uuid,uuid[],text,uuid[]),
  private.can_read_selected_group_story(uuid,uuid,jsonb), private.advance_feed_story_group_authority(),
  private.end_ineligible_feed_story_memberships()
  from public, anon, authenticated, service_role;
grant execute on function public.manage_feed_story_group_member(uuid,uuid,text),
  public.respond_to_feed_story_group(uuid,boolean), public.list_my_feed_story_groups() to authenticated;

create function public.preview_feed_record_story(expected_owner uuid, requested_fields uuid[], requested_audience text, requested_groups uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare scope jsonb;
begin
  if auth.uid() is distinct from expected_owner or not private.record_publication_learner(auth.uid())
    or not private.has_active_feed_session() then
    raise exception 'Current Scholar session required' using errcode='42501';
  end if;
  scope := private.feed_record_consent_scope(auth.uid(), requested_fields, requested_audience, requested_groups);
  if scope is null then raise exception 'Select currently eligible fields and audience' using errcode='22023'; end if;
  return jsonb_build_object('fields',scope->'fields','audience',scope->'audience',
    'confirmation',encode(sha256(convert_to(scope::text,'UTF8')),'hex'));
end;
$$;

create function public.publish_feed_record_story(
  expected_owner uuid, intent uuid, requested_fields uuid[], requested_audience text, confirmation text, requested_groups uuid[]
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  saved private.feed_record_consents%rowtype;
  scope jsonb;
  digest text;
  story uuid;
begin
  if actor is distinct from expected_owner or not private.record_publication_learner(actor)
    or not private.has_active_feed_session() then
    raise exception 'Current Scholar session required' using errcode='42501';
  end if;
  if intent is null or confirmation is null or length(confirmation) <> 64 then
    raise exception 'Preview and confirm the chosen fields and audience first' using errcode='22023';
  end if;
  perform 1 from public.profiles p where p.id = actor for update;
  if not found or not private.record_publication_learner(actor) or not private.has_active_feed_session() then
    raise exception 'Current Scholar session required' using errcode='42501';
  end if;
  if requested_audience = 'selected_groups' then
    if requested_groups is null or cardinality(requested_groups) not between 1 and 10 then
      raise exception 'Select between one and ten Feed groups' using errcode='22023';
    end if;
    -- Membership changes on these groups serialize with the confirmed snapshot.
    perform 1 from private.feed_story_groups g where g.id=any(requested_groups) order by g.id for share;
  end if;
  select c.* into saved from private.feed_record_consents c where c.scholar_id=actor and c.intent_id=intent;
  scope := private.feed_record_consent_scope(actor, requested_fields, requested_audience, requested_groups);
  digest := encode(sha256(convert_to(scope::text,'UTF8')),'hex');
  if saved.story_id is not null then
    if saved.confirmed_digest <> confirmation or saved.confirmed_scope is distinct from scope then
      raise exception 'Share consent changed' using errcode='23505';
    end if;
    if not exists (select 1 from private.feed_record_stories s where s.id=saved.story_id and s.withdrawn_at is null) then
      raise exception 'Story has been withdrawn' using errcode='42501';
    end if;
    return saved.story_id;
  end if;
  if digest is distinct from confirmation then
    raise exception 'Preview changed. Confirm the current fields and audience' using errcode='22023';
  end if;
  insert into private.feed_record_stories(scholar_id,audience) values(actor,requested_audience) returning id into story;
  insert into private.feed_record_consents(story_id,scholar_id,intent_id,field_ids,confirmed_digest,confirmed_scope,policy_version)
    values(story,actor,intent,requested_fields,digest,scope,'feed-record-v1');
  insert into private.feed_record_recipients(story_id,recipient_id,outward_edge,return_edge,block_epoch)
    select story,c.recipient_id,c.outward_edge,c.return_edge,c.block_epoch
    from jsonb_to_recordset(scope->'recipients') c(recipient_id uuid,outward_edge uuid,return_edge uuid,block_epoch uuid);
  return story;
end;
$$;

create or replace function private.feed_record_cards(requested_story uuid, include_private boolean)
returns table (id uuid, audience text, fields jsonb, owned boolean, created_at timestamptz)
language sql stable set search_path = '' as $$
  select s.id,s.audience,c.confirmed_scope->'fields',coalesce(s.scholar_id = auth.uid(),false),s.created_at
  from private.feed_record_stories s join private.feed_record_consents c on c.story_id=s.id
  where s.withdrawn_at is null and (requested_story is null or requested_story=s.id)
    and private.record_publication_learner(s.scholar_id)
    and (s.audience <> 'public' or (
      (auth.uid() is null or not private.user_block_exists(s.scholar_id,auth.uid()))
      and exists (
        select 1 from private.record_publication_authority a where a.scholar_id=s.scholar_id
          and to_jsonb(a.decision_id)=c.confirmed_scope->'public_decision_id'
          and a.revoked_at is null and a.valid_until>now()
      )
    ))
    and (s.audience = 'public' or (include_private and auth.uid() is not null and private.has_active_feed_session()
      and (s.scholar_id = auth.uid() or (
        s.audience = 'friends' and exists (
          select 1 from private.feed_record_recipients r
          join private.feed_record_current_peers(s.scholar_id) p
            on (p.recipient_id,p.outward_edge,p.return_edge) = (r.recipient_id,r.outward_edge,r.return_edge)
          where r.story_id=s.id and r.recipient_id=auth.uid() and r.block_epoch is not distinct from p.block_epoch
        )
      ) or (
        s.audience = 'selected_groups' and private.can_read_selected_group_story(s.scholar_id,auth.uid(),c.confirmed_scope)
      ))))
    and private.feed_record_projection(s.scholar_id,c.field_ids) = c.confirmed_scope->'fields'
  order by s.created_at desc,s.id desc limit 30;
$$;

-- Keep old named arguments and preserve existing receipts and preview digests.
create or replace function public.preview_feed_record_story(expected_owner uuid, requested_fields uuid[], requested_audience text)
returns jsonb language sql stable set search_path = '' as $$
  select public.preview_feed_record_story(expected_owner,requested_fields,requested_audience,'{}'::uuid[]);
$$;

create or replace function public.publish_feed_record_story(
  expected_owner uuid, intent uuid, requested_fields uuid[], requested_audience text, confirmation text
)
returns uuid language sql set search_path = '' as $$
  select public.publish_feed_record_story(expected_owner,intent,requested_fields,requested_audience,confirmation,'{}'::uuid[]);
$$;

revoke all on function public.preview_feed_record_story(uuid,uuid[],text,uuid[]),
  public.publish_feed_record_story(uuid,uuid,uuid[],text,text,uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.preview_feed_record_story(uuid,uuid[],text,uuid[]),
  public.publish_feed_record_story(uuid,uuid,uuid[],text,text,uuid[]) to authenticated;
