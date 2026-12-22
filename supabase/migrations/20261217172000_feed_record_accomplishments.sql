-- M7 Record accomplishment stories. Existing ordinary Feed posts and Inbox permissions stay separate.
create table private.feed_record_stories (
  id uuid primary key default gen_random_uuid(),
  scholar_id uuid not null references public.profiles(id) on delete cascade,
  audience text not null check (audience in ('only_me','friends','public')),
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  unique (id, scholar_id)
);

create table private.feed_record_consents (
  story_id uuid primary key,
  scholar_id uuid not null,
  intent_id uuid not null,
  field_ids uuid[] not null,
  confirmed_digest text not null,
  confirmed_scope jsonb not null,
  policy_version text not null check (policy_version = 'feed-record-v1'),
  confirmed_at timestamptz not null default now(),
  unique (scholar_id, intent_id),
  foreign key (story_id, scholar_id) references private.feed_record_stories(id, scholar_id) on delete cascade
);

create table private.feed_record_recipients (
  story_id uuid not null references private.feed_record_stories(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  outward_edge uuid not null,
  return_edge uuid not null,
  block_epoch uuid,
  primary key (story_id, recipient_id)
);

create table private.feed_record_block_epochs (
  first_user uuid not null references public.profiles(id) on delete cascade,
  second_user uuid not null references public.profiles(id) on delete cascade,
  epoch uuid not null default gen_random_uuid(),
  primary key (first_user,second_user)
);

create index feed_record_stories_recent on private.feed_record_stories (created_at desc, id desc) where withdrawn_at is null;
create index feed_record_stories_author on private.feed_record_stories (scholar_id, created_at desc, id desc) where withdrawn_at is null;
create index feed_record_recipient_lookups on private.feed_record_recipients (recipient_id, story_id);

alter table private.feed_record_stories enable row level security;
alter table private.feed_record_consents enable row level security;
alter table private.feed_record_recipients enable row level security;
alter table private.feed_record_block_epochs enable row level security;
revoke all on private.feed_record_stories, private.feed_record_consents, private.feed_record_recipients, private.feed_record_block_epochs
  from public, anon, authenticated, service_role;

-- Share a single owned accomplishment. Approval and revision logic is shared with M4.
-- Identity and athletic profile fields describe a profile, not an individual accomplishment.
create function private.feed_record_field_options(owner_id uuid)
returns table (field_id uuid, source_id uuid, field text, value jsonb)
language sql stable set search_path = '' as $$
  select v.id, v.source_id, o.field, o.value
  from private.record_publication_values v
  join private.record_publication_options(owner_id) o on o.key = v.id::text
  where v.scholar_id = owner_id
    and v.field in ('service_title','service_hours','leadership_title','skill_label','work_title','project_title');
$$;

create function private.feed_record_projection(owner_id uuid, requested_fields uuid[])
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('field',o.field,'value',o.value) order by o.field, o.field_id)
  from private.feed_record_field_options(owner_id) o
  where o.field_id = any(requested_fields)
  having count(*) = cardinality(requested_fields) and count(distinct o.source_id) = 1
    and cardinality(requested_fields) between 1 and 6;
$$;

-- Both governed reciprocal edges must be current. Keep edge IDs so reconnection
-- creates a new grant which cannot inherit an old story's audience.
create function private.feed_record_current_peers(owner_id uuid)
returns table (recipient_id uuid, outward_edge uuid, return_edge uuid, block_epoch uuid)
language sql stable set search_path = '' as $$
  select a.connected_user_id, a.id, b.id, e.epoch
  from public.user_connections a
  join public.user_connections b on b.user_id = a.connected_user_id and b.connected_user_id = a.user_id
  join public.profiles p on p.id = a.connected_user_id
  left join private.feed_record_block_epochs e on e.first_user=least(owner_id,a.connected_user_id)
    and e.second_user=greatest(owner_id,a.connected_user_id)
  where a.user_id = owner_id and not private.user_block_exists(owner_id,a.connected_user_id)
    and exists (
      select 1 from public.connection_requests c where c.status='accepted'
        and ((c.requester_id=owner_id and c.recipient_id=a.connected_user_id)
          or (c.requester_id=a.connected_user_id and c.recipient_id=owner_id))
    );
$$;

create function private.feed_record_scope(owner_id uuid, requested_fields uuid[], requested_audience text)
returns jsonb language sql stable set search_path = '' as $$
  select case
    when p.fields is null or requested_audience is null or requested_audience not in ('only_me','friends','public')
      or (requested_audience = 'public' and a.decision_id is null) then null
    else jsonb_build_object(
      'fields',p.fields, 'audience',requested_audience, 'public_decision_id',a.decision_id,
      'field_ids',(select jsonb_agg(f order by f) from unnest(requested_fields) f),
      'recipients',case when requested_audience = 'friends' then coalesce((
        select jsonb_agg(to_jsonb(c) order by c.recipient_id) from private.feed_record_current_peers(owner_id) c
      ), '[]'::jsonb) else '[]'::jsonb end
    ) end
  from (select private.feed_record_projection(owner_id, requested_fields) as fields) p
  left join private.record_publication_authority a on requested_audience='public'
    and a.scholar_id=owner_id and a.revoked_at is null and a.valid_until>now();
$$;

create function public.get_feed_record_options(expected_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is distinct from expected_owner or not private.record_publication_learner(auth.uid())
    or not private.has_active_feed_session() then
    raise exception 'Current Scholar session required' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(o) order by o.source_id,o.field,o.field_id)
    from private.feed_record_field_options(auth.uid()) o), '[]'::jsonb);
end;
$$;

create function public.preview_feed_record_story(expected_owner uuid, requested_fields uuid[], requested_audience text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare scope jsonb;
begin
  if auth.uid() is distinct from expected_owner or not private.record_publication_learner(auth.uid())
    or not private.has_active_feed_session() then
    raise exception 'Current Scholar session required' using errcode='42501';
  end if;
  scope := private.feed_record_scope(auth.uid(), requested_fields, requested_audience);
  if scope is null then raise exception 'Select currently eligible fields and audience' using errcode='22023'; end if;
  return jsonb_build_object('fields',scope->'fields','audience',scope->'audience',
    'confirmation',encode(sha256(convert_to(scope::text,'UTF8')),'hex'));
end;
$$;

create function public.publish_feed_record_story(
  expected_owner uuid, intent uuid, requested_fields uuid[], requested_audience text, confirmation text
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
  select c.* into saved from private.feed_record_consents c where c.scholar_id=actor and c.intent_id=intent;
  scope := private.feed_record_scope(actor, requested_fields, requested_audience);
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

create function private.feed_record_cards(requested_story uuid, include_private boolean)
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
      ))))
    and private.feed_record_projection(s.scholar_id,c.field_ids) = c.confirmed_scope->'fields'
  order by s.created_at desc,s.id desc limit 30;
$$;

create function public.list_feed_record_stories()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(o) - 'created_at' order by o.created_at desc, o.id desc),'[]'::jsonb)
  from private.feed_record_cards(null,true) o where auth.uid() is not null;
$$;

-- Owner management is independent of the latest visible Feed stories. Keep
-- withdrawn rows usable as cursor anchors while omitting them from results.
create function public.list_owned_feed_record_stories(expected_owner uuid, before_story uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  before_time timestamptz;
begin
  if actor is null or actor is distinct from expected_owner or not private.has_active_feed_session() then
    raise exception 'Current owner session required' using errcode='42501';
  end if;
  if before_story is not null then
    select s.created_at into before_time
    from private.feed_record_stories s where s.id=before_story and s.scholar_id=actor;
    if not found then raise exception 'Invalid story cursor' using errcode='22023'; end if;
  end if;
  return (
    with candidates as materialized (
      select s.id,s.audience,s.created_at
      from private.feed_record_stories s
      where s.scholar_id=actor and s.withdrawn_at is null
        and (before_story is null or (s.created_at,s.id) < (before_time,before_story))
      order by s.created_at desc,s.id desc limit 31
    ), page as (
      select * from candidates order by created_at desc,id desc limit 30
    )
    select jsonb_build_object(
      'stories',coalesce(jsonb_agg(jsonb_build_object(
        'id',p.id, 'audience',p.audience, 'owned',true, 'fields',coalesce(visible.fields,'[]'::jsonb)
      ) order by p.created_at desc,p.id desc),'[]'::jsonb),
      'nextCursor',case when (select count(*) from candidates)>30
        then (array_agg(p.id order by p.created_at desc,p.id desc))[30] end
    )
    from page p left join lateral private.feed_record_cards(p.id,true) visible on true
  );
end;
$$;

create function public.read_feed_record_story(story_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(o) - 'created_at' from private.feed_record_cards(story_id,true) o where story_id is not null;
$$;

create function public.withdraw_feed_record_story(expected_owner uuid, story_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is distinct from expected_owner or not private.has_active_feed_session() then
    raise exception 'Current owner session required' using errcode='42501';
  end if;
  update private.feed_record_stories s set withdrawn_at=now() where s.id=story_id
    and s.scholar_id=expected_owner and s.withdrawn_at is null;
end;
$$;

-- A later unblock does not revive the recipient's old grant. Rotate even if
-- a concurrent publisher has not yet materialized its recipient rows.
create function private.advance_feed_record_block_epoch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.feed_record_block_epochs(first_user,second_user)
  values (least(new.blocker_id,new.blocked_user_id),greatest(new.blocker_id,new.blocked_user_id))
  on conflict(first_user,second_user) do update set epoch=gen_random_uuid();
  return new;
end;
$$;
create trigger advance_feed_record_block_epoch after insert on public.user_blocks
  for each row execute function private.advance_feed_record_block_epoch();

-- A changed source retires its already-confirmed story even if matching text
-- or values are later restored. Never overwrite the original consent receipt.
create function private.retire_feed_record_source_story()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.feed_record_stories s set withdrawn_at=now()
  where s.withdrawn_at is null and exists (
    select 1 from private.feed_record_consents c
    join private.record_publication_values v on v.id=any(c.field_ids)
    where c.story_id=s.id and v.source_id=old.id
  );
  return null;
end;
$$;
create trigger retire_feed_record_activity_update after update on public.student_activities
  for each row when (old.* is distinct from new.*) execute function private.retire_feed_record_source_story();
create trigger retire_feed_record_activity_delete after delete on public.student_activities
  for each row execute function private.retire_feed_record_source_story();
create trigger retire_feed_record_achievement_update after update on public.achievements
  for each row when (old.* is distinct from new.*) execute function private.retire_feed_record_source_story();
create trigger retire_feed_record_achievement_delete after delete on public.achievements
  for each row execute function private.retire_feed_record_source_story();

revoke all on function private.feed_record_field_options(uuid), private.feed_record_projection(uuid,uuid[]),
  private.feed_record_current_peers(uuid), private.feed_record_scope(uuid,uuid[],text),
  private.feed_record_cards(uuid,boolean), private.advance_feed_record_block_epoch(),
  private.retire_feed_record_source_story()
  from public, anon, authenticated, service_role;
revoke all on function public.get_feed_record_options(uuid), public.preview_feed_record_story(uuid,uuid[],text),
  public.publish_feed_record_story(uuid,uuid,uuid[],text,text), public.list_feed_record_stories(),
  public.list_owned_feed_record_stories(uuid,uuid), public.read_feed_record_story(uuid), public.withdraw_feed_record_story(uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_feed_record_options(uuid), public.preview_feed_record_story(uuid,uuid[],text),
  public.publish_feed_record_story(uuid,uuid,uuid[],text,text), public.list_feed_record_stories(),
  public.list_owned_feed_record_stories(uuid,uuid), public.withdraw_feed_record_story(uuid,uuid) to authenticated;
grant execute on function public.read_feed_record_story(uuid) to anon, authenticated;
