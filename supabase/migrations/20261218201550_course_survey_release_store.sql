-- Private release inventory only. Does not activate learner routes or collect any responses.
begin;
create function course_survey_private.valid_survey_release_snapshot(s jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  m jsonb;
  r jsonb;
  seen text[] := array[]::text[];
  n integer;
begin
  if s is null or jsonb_typeof(s) <> 'object' or octet_length(s::text) > 250000
      or not (s ?& array['catalogRevision','publishedCount','mappings'])
      or s - array['catalogRevision','publishedCount','mappings'] <> '{}'::jsonb
      or jsonb_typeof(s->'catalogRevision') <> 'string' or s->>'catalogRevision' !~ '^[a-zA-Z0-9_-]{1,128}$'
      or jsonb_typeof(s->'publishedCount') <> 'number' or s->>'publishedCount' !~ '^[1-9][0-9]{0,2}$'
      or jsonb_typeof(s->'mappings') <> 'array' then return false; end if;
  n := (s->>'publishedCount')::integer;
  if n > 500 or jsonb_array_length(s->'mappings') <> n then return false; end if;
  for m in select value from jsonb_array_elements(s->'mappings') loop
    if jsonb_typeof(m) <> 'object' or not (m ?& array['courseSlug','revision','audience','before','after'])
      or m - array['courseSlug','revision','audience','before','after'] <> '{}'::jsonb
      or jsonb_typeof(m->'courseSlug') <> 'string' or m->>'courseSlug' !~ '^[a-zA-Z0-9_-]{1,128}$'
      or jsonb_typeof(m->'revision') <> 'string' or m->>'revision' !~ '^[a-zA-Z0-9_-]{1,128}$'
      or jsonb_typeof(m->'audience') <> 'string'
      or m->>'audience' not in ('grade-school','transition-age','adult','retirement')
      or (m->>'courseSlug') = any(seen) then return false; end if;
    foreach r in array array[m->'before',m->'after'] loop
      if jsonb_typeof(r) <> 'object' or not (r ?& array['id','version'])
        or r - array['id','version'] <> '{}'::jsonb
        or jsonb_typeof(r->'id') <> 'string' or r->>'id' !~ '^[a-zA-Z0-9_-]{1,128}$'
        or jsonb_typeof(r->'version') <> 'number' or r->>'version' !~ '^[1-9][0-9]{0,9}$'
        or (r->>'version')::numeric > 2147483647 then return false; end if;
    end loop;
    if m->'before'->>'id' = m->'after'->>'id' then return false; end if;
    seen := array_append(seen,m->>'courseSlug');
  end loop;
  return true;
end;
$$;
create table course_survey_private.survey_release_events (
  sequence bigint primary key check (sequence between 1 and 9007199254740991),
  release_id text not null check (release_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  action text not null check (action in ('published','withdrawn')),
  snapshot jsonb,
  constraint release_metadata_only check (
    (action='published' and course_survey_private.valid_survey_release_snapshot(snapshot))
    or (action='withdrawn' and snapshot is null)
  )
);
create unique index course_survey_release_publication_id
  on course_survey_private.survey_release_events(release_id) where action='published';
alter table course_survey_private.survey_release_events enable row level security;
revoke all on table course_survey_private.survey_release_events from public, anon, authenticated, service_role;

create function course_survey_private.write_survey_release(p_sequence bigint,p_release_id text,p_action text,p_snapshot jsonb)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  previous course_survey_private.survey_release_events%rowtype;
begin
  if p_sequence is null or p_sequence not between 1 and 9007199254740991
    or p_release_id is null or p_release_id !~ '^[a-zA-Z0-9_-]{1,128}$'
    or p_action is null or p_action not in ('published','withdrawn')
    or (p_action='published' and not course_survey_private.valid_survey_release_snapshot(p_snapshot))
    or (p_action='withdrawn' and p_snapshot is not null) then return 'unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('playbook-course-survey-release-v1', 0));
  select * into previous from course_survey_private.survey_release_events where sequence=p_sequence;
  if found then
    if previous.release_id=p_release_id and previous.action=p_action and previous.snapshot is not distinct from p_snapshot
      then return 'replayed'; end if;
    return 'conflict';
  end if;
  select * into previous from course_survey_private.survey_release_events order by sequence desc limit 1;
  if p_sequence <> coalesce(previous.sequence,0)+1 then return 'out-of-order'; end if;
  if p_action='withdrawn' and (previous.action is distinct from 'published' or previous.release_id is distinct from p_release_id)
    then return 'conflict'; end if;
  if p_action='published' and exists (select 1 from course_survey_private.survey_release_events
    where action='published' and release_id=p_release_id) then return 'conflict'; end if;
  insert into course_survey_private.survey_release_events values (p_sequence,p_release_id,p_action,p_snapshot);
  return 'recorded';
end;
$$;

create function course_survey_private.read_survey_release(p_slug text,p_revision text,p_audience text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  current_release course_survey_private.survey_release_events%rowtype;
begin
  if p_slug is null or p_revision is null or p_audience is null then return null; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('playbook-course-survey-release-v1', 0));
  select * into current_release from course_survey_private.survey_release_events order by sequence desc limit 1;
  if current_release.action is distinct from 'published' or not exists (
    select 1 from jsonb_array_elements(current_release.snapshot->'mappings') as mapping(item)
      where item->>'courseSlug'=p_slug and item->>'revision'=p_revision and item->>'audience'=p_audience
  ) then return null; end if;
  return jsonb_build_object('releaseId',current_release.release_id,'snapshot',current_release.snapshot);
end;
$$;
revoke all on function course_survey_private.valid_survey_release_snapshot(jsonb),
  course_survey_private.write_survey_release(bigint,text,text,jsonb),
  course_survey_private.read_survey_release(text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function course_survey_private.write_survey_release(bigint,text,text,jsonb),
  course_survey_private.read_survey_release(text,text,text) to service_role;
comment on table course_survey_private.survey_release_events is
  'Append-only release metadata; no enrollment identifiers, responses, or lesson bodies.';
commit;
