-- Dormant storage for verified authenticated course survey responses.
-- This schema is deliberately not exposed by PostgREST; there is no public wrapper.
begin;

create schema course_survey_private;
revoke all on schema course_survey_private from public, anon, authenticated, service_role;
grant usage on schema course_survey_private to service_role;

create table course_survey_private.receipts (
  slot text primary key check (slot ~ '^[a-f0-9]{64}$'),
  pairing_key text check (pairing_key ~ '^[a-f0-9]{64}$'),
  course_slug text not null check (course_slug ~ '^[a-zA-Z0-9_-]{1,128}$'),
  course_revision text not null check (course_revision ~ '^[a-zA-Z0-9_-]{1,128}$'),
  phase text not null check (phase in ('before', 'after')),
  survey_id text not null check (survey_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  survey_version bigint not null check (survey_version between 1 and 9007199254740991),
  disposition text not null check (disposition in ('submitted', 'skipped')),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  unique (slot, disposition),
  check (disposition = 'submitted' or pairing_key is null)
);

create table course_survey_private.answers (
  slot text primary key,
  disposition text not null default 'submitted' check (disposition = 'submitted'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 210000),
  foreign key (slot, disposition)
    references course_survey_private.receipts (slot, disposition) on delete cascade
);

alter table course_survey_private.receipts enable row level security;
alter table course_survey_private.answers enable row level security;
revoke all on course_survey_private.receipts, course_survey_private.answers
  from public, anon, authenticated, service_role;
-- The trusted writer can insert, and can look up only the existing fingerprint for idempotency.
grant select (slot, fingerprint) on course_survey_private.receipts to service_role;
grant insert (slot, pairing_key, course_slug, course_revision, phase, survey_id, survey_version,
  disposition, fingerprint) on course_survey_private.receipts to service_role;
grant insert (slot, payload) on course_survey_private.answers to service_role;
create policy survey_service_insert_receipt on course_survey_private.receipts
  for insert to service_role with check (true);
create policy survey_service_retry_receipt on course_survey_private.receipts
  for select to service_role using (true);
create policy survey_service_insert_answer on course_survey_private.answers
  for insert to service_role with check (true);

create function course_survey_private.store_once(
  p_slot text, p_pairing_key text, p_course_slug text, p_course_revision text, p_phase text,
  p_survey_id text, p_survey_version bigint, p_disposition text, p_fingerprint text, p_answers jsonb
) returns table (kind text, fingerprint text)
language plpgsql volatile security invoker set search_path = '' as $$
declare
  inserted boolean;
  previous_fingerprint text;
begin
  if (p_disposition = 'submitted' and (
      p_answers is null or jsonb_typeof(p_answers) <> 'object'
      or octet_length(p_answers::text) > 210000
    )) or (p_disposition = 'skipped' and (p_answers is not null or p_pairing_key is not null)) then
    raise invalid_parameter_value;
  end if;
  if p_disposition = 'submitted' and (
    (select count(*) from jsonb_each(p_answers)) > 50
    or exists (select 1 from jsonb_each(p_answers) as item(name, answer)
      where name !~ '^[a-zA-Z0-9_-]{1,128}$'
        or jsonb_typeof(answer) <> 'string'
        or length(answer #>> '{}') not between 1 and 1000)
  ) then
    raise invalid_parameter_value;
  end if;

  insert into course_survey_private.receipts as r
    (slot, pairing_key, course_slug, course_revision, phase, survey_id, survey_version, disposition, fingerprint)
  values (p_slot, p_pairing_key, p_course_slug, p_course_revision, p_phase,
    p_survey_id, p_survey_version, p_disposition, p_fingerprint)
  on conflict (slot) do nothing
  returning true into inserted;

  if inserted is true then
    if p_disposition = 'submitted' then
      insert into course_survey_private.answers (slot, payload) values (p_slot, p_answers);
    end if;
    return query select 'inserted'::text, null::text;
    return;
  end if;

  -- At READ COMMITTED, this separate statement observes a concurrently committed winner.
  -- Higher isolation may require retry by the caller instead of exposing a response.
  select r.fingerprint into strict previous_fingerprint
    from course_survey_private.receipts as r where r.slot = p_slot;
  return query select 'existing'::text, previous_fingerprint;
end;
$$;

revoke all on function course_survey_private.store_once(text,text,text,text,text,text,bigint,text,text,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function course_survey_private.store_once(text,text,text,text,text,text,bigint,text,text,jsonb)
  to service_role;

comment on column course_survey_private.receipts.pairing_key is
  'Optional authorized HMAC for one course revision only. Never store direct learner identity or enable cross-course joins.';
comment on table course_survey_private.answers is
  'Raw private answers. Keep outside browser APIs and exports. No application role has SELECT privileges.';
commit;
