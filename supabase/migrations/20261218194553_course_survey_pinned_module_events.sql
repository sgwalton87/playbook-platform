-- Private revision-pinned event source, with no live observer or route.
begin;
create table course_survey_private.required_module_events (
  before_slot text not null references course_survey_private.first_content_boundaries (before_slot),
  module_key text not null check (module_key ~ '^[a-zA-Z0-9_-]{1,128}$'),
  event_sequence bigint not null check (event_sequence between 1 and 9007199254740991),
  event_token text not null check (event_token ~ '^[a-f0-9]{64}$'),
  event_kind text not null check (event_kind in ('verified-completed', 'revoked')),
  primary key (before_slot, module_key, event_sequence),
  unique (before_slot, event_token)
);
alter table course_survey_private.required_module_events enable row level security;
revoke all on course_survey_private.required_module_events from public, anon, authenticated, service_role;
grant select, insert on course_survey_private.required_module_events to service_role;
create policy module_event_service_read on course_survey_private.required_module_events for select to service_role using (true);
create policy module_event_service_append on course_survey_private.required_module_events for insert to service_role with check (true);

-- Even a direct backend INSERT must name a required member of the current pinned
-- revision and preserve stream order. Always lock publication before enrollment.
create function course_survey_private.guard_required_module_event()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
declare
  scoped course_survey_private.first_content_boundaries;
  manifest jsonb;
  latest course_survey_private.required_module_events;
begin
  select b.* into strict scoped from course_survey_private.first_content_boundaries as b
    where b.before_slot=new.before_slot;
  perform course_survey_private.lock_course_publication(scoped.course_slug);
  perform course_survey_private.lock_before_slot(new.before_slot);
  manifest := course_survey_private.read_current_course_manifest(scoped.course_slug, scoped.course_revision);
  if manifest is null or not exists (
    select 1 from jsonb_array_elements(manifest->'modules') as m(value)
    where m.value->>'key'=new.module_key and m.value->'required'='true'::jsonb
  ) then raise insufficient_privilege; end if;
  select e.* into latest from course_survey_private.required_module_events as e
    where e.before_slot=new.before_slot and e.module_key=new.module_key order by e.event_sequence desc limit 1;
  if new.event_sequence <> coalesce(latest.event_sequence,0)+1
    or (new.event_kind='revoked' and latest.event_kind is distinct from 'verified-completed')
    or (new.event_kind='verified-completed' and latest.event_kind='verified-completed')
  then raise invalid_parameter_value; end if;
  return new;
end;
$$;
create trigger required_module_event_order before insert on course_survey_private.required_module_events
for each row execute function course_survey_private.guard_required_module_event();

create function course_survey_private.append_required_module_event(
  p_slot text, p_enrollment_binding text, p_course_slug text, p_revision text,
  p_module_key text, p_sequence bigint, p_token text, p_kind text
) returns text language plpgsql volatile security invoker set search_path = '' as $$
declare
  manifest jsonb;
  prior course_survey_private.required_module_events;
  latest course_survey_private.required_module_events;
begin
  if p_module_key is null or p_module_key !~ '^[a-zA-Z0-9_-]{1,128}$'
    or p_sequence is null or p_sequence not between 1 and 9007199254740991
    or p_token is null or p_token !~ '^[a-f0-9]{64}$'
    or p_kind is null or p_kind not in ('verified-completed','revoked')
  then raise invalid_parameter_value; end if;
  perform course_survey_private.lock_course_publication(p_course_slug);
  manifest := course_survey_private.read_current_course_manifest(p_course_slug, p_revision);
  if manifest is null or not exists (
    select 1 from jsonb_array_elements(manifest->'modules') as m(value)
    where m.value->>'key'=p_module_key and m.value->'required'='true'::jsonb
  ) then raise insufficient_privilege; end if;
  perform course_survey_private.claim_first_content_boundary(p_slot, p_enrollment_binding, p_course_slug, p_revision);

  select e.* into prior from course_survey_private.required_module_events as e
    where e.before_slot=p_slot and e.module_key=p_module_key and e.event_sequence=p_sequence;
  if found then
    return case when prior.event_token=p_token and prior.event_kind=p_kind then 'replayed' else 'conflict' end;
  end if;
  if exists (select 1 from course_survey_private.required_module_events as e
    where e.before_slot=p_slot and e.event_token=p_token)
  then return 'conflict'; end if;
  select e.* into latest from course_survey_private.required_module_events as e
    where e.before_slot=p_slot and e.module_key=p_module_key order by e.event_sequence desc limit 1;
  if p_sequence <> coalesce(latest.event_sequence,0)+1 then return 'out-of-order'; end if;
  if (p_kind='revoked' and latest.event_kind is distinct from 'verified-completed')
    or (p_kind='verified-completed' and latest.event_kind='verified-completed')
  then return 'invalid-transition'; end if;
  insert into course_survey_private.required_module_events (before_slot,module_key,event_sequence,event_token,event_kind)
    values (p_slot,p_module_key,p_sequence,p_token,p_kind);
  return 'recorded';
end;
$$;

-- Read-only projection of the effective latest event for each required module.
-- No absent module is fabricated. Lock before reading if composing with proof.record.
create function course_survey_private.read_required_module_evidence(
  p_slot text, p_enrollment_binding text, p_course_slug text, p_revision text
) returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  manifest jsonb;
  evidence jsonb;
begin
  perform course_survey_private.lock_course_publication(p_course_slug);
  perform course_survey_private.lock_before_slot(p_slot);
  if not exists (select 1 from course_survey_private.first_content_boundaries as b
    where b.before_slot=p_slot and b.enrollment_binding=p_enrollment_binding
      and b.course_slug=p_course_slug and b.course_revision=p_revision)
  then return null; end if;
  manifest := course_survey_private.read_current_course_manifest(p_course_slug,p_revision);
  if manifest is null then return null; end if;
  select jsonb_agg(jsonb_build_object(
    'moduleKey', effective.module_key, 'eventId', effective.event_token, 'state', effective.event_kind
  ) order by effective.module_key) into evidence
  from (
    select distinct on (e.module_key) e.module_key,e.event_token,e.event_kind
    from course_survey_private.required_module_events as e where e.before_slot=p_slot
    order by e.module_key,e.event_sequence desc
  ) as effective;
  return jsonb_build_object('manifest',manifest,'evidence',coalesce(evidence,'[]'::jsonb));
end;
$$;

revoke all on function course_survey_private.guard_required_module_event(),
  course_survey_private.append_required_module_event(text,text,text,text,text,bigint,text,text),
  course_survey_private.read_required_module_evidence(text,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function course_survey_private.append_required_module_event(text,text,text,text,text,bigint,text,text),
  course_survey_private.read_required_module_evidence(text,text,text,text) to service_role;
comment on table course_survey_private.required_module_events is
  'Opaque source events for exact-revision survey eligibility only; never store learner IDs, lesson bodies, grades or rewards.';
commit;
