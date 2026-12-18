-- Private survey eligibility proof; deliberately separate from awards and learning state.
begin;
create table course_survey_private.exact_completion_proofs (
  before_slot text primary key references course_survey_private.first_content_boundaries (before_slot),
  proof_fingerprint text not null check (proof_fingerprint ~ '^[a-f0-9]{64}$')
);
alter table course_survey_private.exact_completion_proofs enable row level security;
revoke all on course_survey_private.exact_completion_proofs from public, anon, authenticated, service_role;
grant select (before_slot, proof_fingerprint), insert (before_slot, proof_fingerprint)
  on course_survey_private.exact_completion_proofs to service_role;
create policy exact_completion_service_read on course_survey_private.exact_completion_proofs
  for select to service_role using (true);
create policy exact_completion_service_insert on course_survey_private.exact_completion_proofs
  for insert to service_role with check (true);

-- The caller verifies the exact current manifest and full set of module events.
-- Claiming the bound scope serializes this proof and preserves prior enrollment.
create function course_survey_private.record_exact_completion(
  p_slot text, p_enrollment_binding text, p_course_slug text, p_revision text, p_fingerprint text
) returns text language plpgsql volatile security invoker set search_path = '' as $$
declare
  inserted boolean;
begin
  perform course_survey_private.claim_first_content_boundary(
    p_slot, p_enrollment_binding, p_course_slug, p_revision);
  insert into course_survey_private.exact_completion_proofs (before_slot, proof_fingerprint)
    values (p_slot, p_fingerprint) on conflict (before_slot) do nothing returning true into inserted;
  if inserted is true then return 'recorded'; end if;
  if exists (select 1 from course_survey_private.exact_completion_proofs as p
    where p.before_slot = p_slot and p.proof_fingerprint = p_fingerprint)
  then return 'replayed'; end if;
  return 'conflict';
end;
$$;

-- Read-only positive projection. Never insert or claim scope during a read.
create function course_survey_private.project_exact_completion(
  p_slot text, p_enrollment_binding text, p_course_slug text, p_revision text, p_fingerprint text
) returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from course_survey_private.exact_completion_proofs as p
    join course_survey_private.first_content_boundaries as b on b.before_slot = p.before_slot
    where p.before_slot = p_slot and p.proof_fingerprint = p_fingerprint
      and b.enrollment_binding = p_enrollment_binding and b.course_slug = p_course_slug
      and b.course_revision = p_revision
  );
$$;

-- No synthetic "first content" marker is manufactured for already verified completion.
-- A durable exact completion independently excludes a new baseline for the same slot.
create or replace function course_survey_private.guard_before_receipt()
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
    or exists (select 1 from course_survey_private.exact_completion_proofs as p where p.before_slot = new.slot)
  then raise insufficient_privilege; end if;
  return new;
end;
$$;

revoke all on function course_survey_private.record_exact_completion(text,text,text,text,text),
  course_survey_private.project_exact_completion(text,text,text,text,text),
  course_survey_private.guard_before_receipt() from public, anon, authenticated, service_role;
grant execute on function course_survey_private.record_exact_completion(text,text,text,text,text),
  course_survey_private.project_exact_completion(text,text,text,text,text) to service_role;
comment on table course_survey_private.exact_completion_proofs is
  'Survey eligibility only. Contains no user identifiers, raw module events, grades, survey answers or reporting metrics.';
commit;
