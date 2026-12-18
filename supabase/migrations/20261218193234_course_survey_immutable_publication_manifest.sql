-- Default-dormant revision authority; no course body, learner record, or app route.
begin;
create function course_survey_private.valid_course_manifest_modules(p_modules jsonb)
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
begin
  if p_modules is null or jsonb_typeof(p_modules) <> 'array'
    or octet_length(p_modules::text) > 160000 then return false; end if;
  if exists (select 1 from jsonb_array_elements(p_modules) as item(value)
    where jsonb_typeof(value) <> 'object') then return false; end if;
  if jsonb_array_length(p_modules) not between 1 and 500
      or exists (select 1 from jsonb_array_elements(p_modules) as item(value)
        where jsonb_typeof(value) <> 'object'
          or not (value ?& array['key','title','required','contentDigest'])
          or value - array['key','title','required','contentDigest'] <> '{}'::jsonb
          or jsonb_typeof(value->'key') <> 'string' or value->>'key' !~ '^[a-zA-Z0-9_-]{1,128}$'
          or jsonb_typeof(value->'title') <> 'string' or length(value->>'title') not between 1 and 160
          or jsonb_typeof(value->'required') <> 'boolean'
          or jsonb_typeof(value->'contentDigest') <> 'string' or value->>'contentDigest' !~ '^[a-f0-9]{64}$')
      or (select count(distinct value->>'key') from jsonb_array_elements(p_modules) as item(value))
        <> jsonb_array_length(p_modules)
      or not exists (select 1 from jsonb_array_elements(p_modules) as item(value) where value->'required' = 'true'::jsonb)
  then return false; end if;
  return true;
end;
$$;
revoke all on function course_survey_private.valid_course_manifest_modules(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function course_survey_private.valid_course_manifest_modules(jsonb) to service_role;

create table course_survey_private.published_revision_manifests (
  course_slug text not null check (course_slug ~ '^[a-zA-Z0-9_-]{1,128}$'),
  revision text not null check (revision ~ '^[a-zA-Z0-9_-]{1,128}$'),
  title text not null check (length(title) between 1 and 160),
  modules jsonb not null constraint course_manifest_metadata_only check (course_survey_private.valid_course_manifest_modules(modules)),
  digest text not null constraint course_manifest_exact_digest check (
    digest = encode(sha256(convert_to(jsonb_build_array(course_slug, revision, title, modules)::text, 'UTF8')), 'hex')
  ),
  primary key (course_slug, revision)
);
create table course_survey_private.revision_publication_events (
  course_slug text not null,
  revision text not null,
  event_sequence bigint not null check (event_sequence between 1 and 9007199254740991),
  action text not null check (action in ('published', 'withdrawn')),
  primary key (course_slug, event_sequence),
  foreign key (course_slug, revision) references course_survey_private.published_revision_manifests (course_slug, revision)
);
alter table course_survey_private.published_revision_manifests enable row level security;
alter table course_survey_private.revision_publication_events enable row level security;
revoke all on course_survey_private.published_revision_manifests, course_survey_private.revision_publication_events
  from public, anon, authenticated, service_role;
grant select, insert on course_survey_private.published_revision_manifests, course_survey_private.revision_publication_events
  to service_role;
create policy revision_manifests_service_read on course_survey_private.published_revision_manifests
  for select to service_role using (true);
create policy revision_manifests_service_write on course_survey_private.published_revision_manifests
  for insert to service_role with check (true);
create policy publication_events_service_read on course_survey_private.revision_publication_events
  for select to service_role using (true);
create policy publication_events_service_write on course_survey_private.revision_publication_events
  for insert to service_role with check (true);

-- Use before checking publication during any future revision-bound module evidence transaction.
create function course_survey_private.lock_course_publication(p_course_slug text)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_course_slug is null or p_course_slug !~ '^[a-zA-Z0-9_-]{1,128}$' then
    raise invalid_parameter_value;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_course_slug, 295490109));
end;
$$;

-- The publisher resolves genuine approved publication in the server. Do not accept
-- a request timestamp, slug alone or browser assertion as immutable revision authority.
create function course_survey_private.write_course_publication(
  p_course_slug text, p_revision text, p_sequence bigint, p_action text, p_title text, p_modules jsonb
) returns text language plpgsql volatile security invoker set search_path = '' as $$
declare
  wanted_digest text;
  old_digest text;
  prior course_survey_private.revision_publication_events;
  latest course_survey_private.revision_publication_events;
begin
  if p_revision is null or p_revision !~ '^[a-zA-Z0-9_-]{1,128}$' or p_sequence is null
    or p_sequence not between 1 and 9007199254740991
    or p_action is null or p_action not in ('published','withdrawn')
  then raise invalid_parameter_value; end if;

  if p_action = 'published' then
    if p_title is null or p_title <> btrim(p_title) or length(p_title) not between 1 and 160
      or p_modules is null or jsonb_typeof(p_modules) <> 'array'
      or octet_length(p_modules::text) > 160000
    then raise invalid_parameter_value; end if;
    if not course_survey_private.valid_course_manifest_modules(p_modules) then
      raise invalid_parameter_value;
    end if;
    wanted_digest := encode(sha256(convert_to(jsonb_build_array(p_course_slug, p_revision, p_title, p_modules)::text, 'UTF8')), 'hex');
  elsif p_title is not null or p_modules is not null then
    raise invalid_parameter_value;
  end if;

  perform course_survey_private.lock_course_publication(p_course_slug);
  select e.* into prior from course_survey_private.revision_publication_events as e
    where e.course_slug = p_course_slug and e.event_sequence = p_sequence;
  if found then
    if prior.revision <> p_revision or prior.action <> p_action then return 'conflict'; end if;
    if p_action = 'withdrawn' then return 'replayed'; end if;
    select m.digest into old_digest from course_survey_private.published_revision_manifests as m
      where m.course_slug = p_course_slug and m.revision = p_revision;
    return case when old_digest = wanted_digest then 'replayed' else 'conflict' end;
  end if;

  select e.* into latest from course_survey_private.revision_publication_events as e
    where e.course_slug = p_course_slug order by e.event_sequence desc limit 1;
  if p_sequence <> coalesce(latest.event_sequence,0) + 1 then return 'out-of-order'; end if;

  if p_action = 'published' then
    insert into course_survey_private.published_revision_manifests as m
      (course_slug, revision, title, modules, digest)
      values (p_course_slug, p_revision, p_title, p_modules, wanted_digest)
      on conflict (course_slug, revision) do nothing;
    select m.digest into strict old_digest from course_survey_private.published_revision_manifests as m
      where m.course_slug = p_course_slug and m.revision = p_revision;
    if old_digest <> wanted_digest then return 'conflict'; end if;
  elsif latest.action is distinct from 'published' or latest.revision is distinct from p_revision then
    return 'conflict';
  end if;

  insert into course_survey_private.revision_publication_events (course_slug, revision, event_sequence, action)
    values (p_course_slug, p_revision, p_sequence, p_action);
  return 'recorded';
end;
$$;

-- The server verifies current learner enrollment before projecting pinned metadata.
-- No bodies or per-module internal digests are ever returned by this projection.
create function course_survey_private.read_current_course_manifest(p_course_slug text, p_revision text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with newest as (
    select e.revision, e.action from course_survey_private.revision_publication_events as e
    where e.course_slug = p_course_slug order by e.event_sequence desc limit 1
  )
  select jsonb_build_object(
    'courseSlug', m.course_slug, 'revision', m.revision, 'title', m.title, 'digest', m.digest,
    'modules', (select jsonb_agg(jsonb_build_object('key',x.value->>'key','title',x.value->>'title',
      'required',x.value->'required') order by x.at)
      from jsonb_array_elements(m.modules) with ordinality as x(value,at))
  )
  from newest join course_survey_private.published_revision_manifests as m
    on m.course_slug=p_course_slug and m.revision=newest.revision
  where newest.action='published' and newest.revision=p_revision;
$$;

-- Server content provider verifies a candidate lesson against this current pinned digest.
create function course_survey_private.read_current_course_lesson_digest(
  p_course_slug text, p_revision text, p_lesson_key text
) returns text language sql stable security invoker set search_path = '' as $$
  with newest as (
    select e.revision, e.action from course_survey_private.revision_publication_events as e
    where e.course_slug=p_course_slug order by e.event_sequence desc limit 1
  )
  select item.value->>'contentDigest'
  from newest join course_survey_private.published_revision_manifests as m
    on m.course_slug=p_course_slug and m.revision=newest.revision
  cross join lateral jsonb_array_elements(m.modules) as item(value)
  where newest.action='published' and newest.revision=p_revision and item.value->>'key'=p_lesson_key;
$$;

revoke all on function course_survey_private.lock_course_publication(text),
  course_survey_private.write_course_publication(text,text,bigint,text,text,jsonb),
  course_survey_private.read_current_course_manifest(text,text),
  course_survey_private.read_current_course_lesson_digest(text,text,text) from public, anon, authenticated, service_role;
grant execute on function course_survey_private.lock_course_publication(text),
  course_survey_private.write_course_publication(text,text,bigint,text,text,jsonb),
  course_survey_private.read_current_course_manifest(text,text),
  course_survey_private.read_current_course_lesson_digest(text,text,text) to service_role;

comment on table course_survey_private.published_revision_manifests is
  'Append-only approved revision membership and content digests only; never store lesson bodies, learner identities or response data.';
commit;
