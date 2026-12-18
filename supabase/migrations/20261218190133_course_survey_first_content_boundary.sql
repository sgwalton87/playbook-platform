-- Private, dormant coordination for an authorized learner's published revision.
begin;
create table course_survey_private.first_content_boundaries (
  before_slot text primary key check (before_slot ~ '^[a-f0-9]{64}$'),
  enrollment_binding text not null check (enrollment_binding ~ '^[a-f0-9]{64}$'),
  course_slug text not null check (course_slug ~ '^[a-zA-Z0-9_-]{1,128}$'),
  course_revision text not null check (course_revision ~ '^[a-zA-Z0-9_-]{1,128}$')
);

create table course_survey_private.first_content_intents (
  before_slot text primary key references course_survey_private.first_content_boundaries (before_slot),
  recorded_at timestamptz not null default now()
);
alter table course_survey_private.first_content_boundaries enable row level security;
alter table course_survey_private.first_content_intents enable row level security;
revoke all on course_survey_private.first_content_boundaries, course_survey_private.first_content_intents
  from public, anon, authenticated, service_role;
grant select (before_slot, enrollment_binding, course_slug, course_revision),
  insert (before_slot, enrollment_binding, course_slug, course_revision)
  on course_survey_private.first_content_boundaries to service_role;
grant select (before_slot), insert (before_slot)
  on course_survey_private.first_content_intents to service_role;
create policy first_content_boundary_service_read on course_survey_private.first_content_boundaries
  for select to service_role using (true);
create policy first_content_boundary_service_insert on course_survey_private.first_content_boundaries
  for insert to service_role with check (true);
create policy first_content_intent_service_read on course_survey_private.first_content_intents
  for select to service_role using (true);
create policy first_content_intent_service_insert on course_survey_private.first_content_intents
  for insert to service_role with check (true);

-- Both delivery and the underlying receipt INSERT share a database transaction lock.
-- The digest scopes it to one learner/course/published revision without storing an identity.
create function course_survey_private.lock_before_slot(p_before_slot text)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_before_slot is null or p_before_slot !~ '^[a-f0-9]{64}$' then
    raise invalid_parameter_value;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_before_slot, 87388741));
end;
$$;

-- Only call after verifying real active enrollment and the server-owned published revision.
-- Once claimed, an enrollment change cannot replace this boundary or erase prior exposure.
create function course_survey_private.claim_first_content_boundary(
  p_before_slot text, p_enrollment_binding text, p_course_slug text, p_course_revision text
) returns text language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform course_survey_private.lock_before_slot(p_before_slot);
  insert into course_survey_private.first_content_boundaries
    (before_slot, enrollment_binding, course_slug, course_revision)
    values (p_before_slot, p_enrollment_binding, p_course_slug, p_course_revision)
    on conflict (before_slot) do nothing;

  if not exists (
    select 1 from course_survey_private.first_content_boundaries as b
    where b.before_slot = p_before_slot and b.enrollment_binding = p_enrollment_binding
      and b.course_slug = p_course_slug and b.course_revision = p_course_revision
  ) then raise insufficient_privilege; end if;

  if exists (select 1 from course_survey_private.first_content_intents as i
    where i.before_slot = p_before_slot) then return 'marked'; end if;
  return 'unmarked';
end;
$$;

create function course_survey_private.record_first_content_intent(
  p_before_slot text, p_enrollment_binding text, p_course_slug text, p_course_revision text
) returns boolean language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform course_survey_private.claim_first_content_boundary(
    p_before_slot, p_enrollment_binding, p_course_slug, p_course_revision);
  insert into course_survey_private.first_content_intents (before_slot)
    values (p_before_slot) on conflict (before_slot) do nothing;
  return true;
end;
$$;

-- An INSERT from the trusted database role also serializes with receipt insertion.
create function course_survey_private.guard_first_content_intent()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform course_survey_private.lock_before_slot(new.before_slot);
  return new;
end;
$$;
create trigger course_survey_first_content_intent_lock
before insert on course_survey_private.first_content_intents
for each row execute function course_survey_private.guard_first_content_intent();

-- A direct call to the older writer cannot bypass the boundary. Existing slots are
-- immutable, so exact authorized retries may still observe their prior fingerprint.
create function course_survey_private.guard_before_receipt()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
begin
  if new.phase <> 'before' then return new; end if;
  perform course_survey_private.lock_before_slot(new.slot);
  if exists (select 1 from course_survey_private.receipts as r where r.slot = new.slot) then
    return new;
  end if;
  if not exists (select 1 from course_survey_private.first_content_boundaries as b
    where b.before_slot = new.slot and b.course_slug = new.course_slug and b.course_revision = new.course_revision)
    or exists (select 1 from course_survey_private.first_content_intents as i where i.before_slot = new.slot)
  then raise insufficient_privilege; end if;
  return new;
end;
$$;

create trigger course_survey_before_receipt_boundary
before insert on course_survey_private.receipts
for each row execute function course_survey_private.guard_before_receipt();

revoke all on function course_survey_private.lock_before_slot(text),
  course_survey_private.claim_first_content_boundary(text,text,text,text),
  course_survey_private.record_first_content_intent(text,text,text,text),
  course_survey_private.guard_before_receipt(),
  course_survey_private.guard_first_content_intent() from public, anon, authenticated, service_role;
grant execute on function course_survey_private.lock_before_slot(text),
  course_survey_private.claim_first_content_boundary(text,text,text,text),
  course_survey_private.record_first_content_intent(text,text,text,text)
  to service_role;
comment on table course_survey_private.first_content_intents is
  'Append-only server delivery commitments for a verified published revision, not proof of reading or timestamps used as authority.';
commit;
