\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
 ('00000000-0000-4000-8000-000000001001','m10-synthetic-owner@example.invalid'),
 ('00000000-0000-4000-8000-000000001002','m10-synthetic-viewer@example.invalid');

insert into public.profiles(id, username, role, profile_mode, onboarding_completed)
values
 ('00000000-0000-4000-8000-000000001001','m10-owner','scholar','scholar',true),
 ('00000000-0000-4000-8000-000000001002','m10-viewer','scholar','scholar',true)
on conflict(id) do update set role=excluded.role, profile_mode=excluded.profile_mode,
 onboarding_completed=excluded.onboarding_completed;

insert into private.record_publication_authority(scholar_id, decision_id, valid_until)
values ('00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000001003',now()+interval '1 day');

insert into public.student_activities(id, student_id, activity_name, description, verified)
values
 ('00000000-0000-4000-8000-000000001004','00000000-0000-4000-8000-000000001001','Synthetic featured service','Private source detail',true),
 ('00000000-0000-4000-8000-000000001005','00000000-0000-4000-8000-000000001001','Synthetic older service','Private legacy detail',true);

insert into private.record_publication_values(id, scholar_id, source_id, field, source_revision, label, valid_until, source_reviewed_at)
select
  case a.id when '00000000-0000-4000-8000-000000001004' then '00000000-0000-4000-8000-000000001006'::uuid
    else '00000000-0000-4000-8000-000000001007'::uuid end,
  a.student_id, a.id, 'service_title',
  private.record_publication_source_revision(a.student_id, a.id, 'service_title'),
  a.activity_name, now()+interval '1 day',
  case a.id when '00000000-0000-4000-8000-000000001004' then '2026-12-17T18:00:01Z'::timestamptz else null end
from public.student_activities a where a.id in
 ('00000000-0000-4000-8000-000000001004','00000000-0000-4000-8000-000000001005');

insert into private.record_publications(token, scholar_id, decision_id, selection, consent_version, engine_version)
values ('00000000-0000-4000-8000-000000001008','00000000-0000-4000-8000-000000001001',
 '00000000-0000-4000-8000-000000001003','{"00000000-0000-4000-8000-000000001006":"Synthetic featured service"}',
 'record-public-v1',null);

set local role anon;
do $$
declare response jsonb := public.read_record_publication('00000000-0000-4000-8000-000000001008');
begin
  if response is distinct from '[{"field":"service_title","value":"Synthetic featured service"}]'::jsonb then
    raise exception 'Legacy publication changed its disclosure scope';
  end if;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001002',true);
do $$
begin
  begin
    perform public.confirm_record_publication('00000000-0000-4000-8000-000000001001',
      '{"00000000-0000-4000-8000-000000001006":"Synthetic featured service"}','record-public-provenance-v1');
    raise exception 'Cross-account confirmation unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000001001',true);
select set_config('test.publication_token', public.confirm_record_publication(
  '00000000-0000-4000-8000-000000001001',
  '{"00000000-0000-4000-8000-000000001006":"Synthetic featured service",
    "00000000-0000-4000-8000-000000001007":"Synthetic older service"}',
  'record-public-provenance-v1')::text,true) is not null as published;

reset role;
alter table private.record_publications alter column engine_version set default 'record-publication.future';
set local role anon;
do $$
declare
  token uuid := current_setting('test.publication_token')::uuid;
  response jsonb := public.read_record_publication(token);
  current_claim jsonb;
  legacy_claim jsonb;
begin
  if public.read_record_publication('00000000-0000-4000-8000-000000001008') is not null then
    raise exception 'Old link still returns data after reconfirmation';
  end if;
  select claim into current_claim from jsonb_array_elements(response) claim where claim->>'value'='Synthetic featured service';
  select claim into legacy_claim from jsonb_array_elements(response) claim where claim->>'value'='Synthetic older service';
  if current_claim->'provenance' is distinct from jsonb_build_object(
    'schemaVersion','record-publication-provenance.v1','source','reviewed-record-evidence',
    'sourceReviewedOn','2026-12-17','generatedOn',(now() at time zone 'UTC')::date,
    'engineVersion','record-publication.v1'
  ) then raise exception 'Current claim lost its safe provenance or historical engine version'; end if;
  if legacy_claim is null or legacy_claim #> '{provenance,source}' is distinct from 'null'::jsonb
     or legacy_claim #> '{provenance,sourceReviewedOn}' is distinct from 'null'::jsonb then
    raise exception 'Unrecorded source history was inferred';
  end if;
  if response::text ~ 'Private source detail|Private legacy detail|00000000-' then
    raise exception 'Shared Record exposed private source data';
  end if;
end $$;

reset role;
update public.student_activities set verified=false
where id='00000000-0000-4000-8000-000000001004';
set local role anon;
do $$
begin
  if coalesce(public.read_record_publication(current_setting('test.publication_token')::uuid)::text,'')
     like '%Synthetic featured service%' then
    raise exception 'Withdrawn source remains visible';
  end if;
end $$;

rollback;
