-- Preserve unknown metadata on publications and reviewed values from older releases.
alter table private.record_publication_values
  add column source_reviewed_at timestamptz;
alter table private.record_publication_values
  alter column source_reviewed_at set default statement_timestamp();

alter table private.record_publications
  add column engine_version text check (engine_version ~ '^[a-z][a-z0-9.-]{0,63}$');
alter table private.record_publications
  alter column engine_version set default 'record-publication.v1';

alter table private.record_publications
  drop constraint record_publications_consent_version_check,
  add constraint record_publications_consent_version_check
    check (consent_version in ('record-public-v1', 'record-public-provenance-v1'));

create or replace function public.confirm_record_publication(expected_owner uuid, confirmed jsonb, consent_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  decision uuid;
  current_selection jsonb;
  current_token uuid;
begin
  if consent_version is null
    or consent_version not in ('record-public-v1', 'record-public-provenance-v1')
    or jsonb_typeof(confirmed) is distinct from 'object' or confirmed = '{}'::jsonb
    or octet_length(confirmed::text) > 8192 then
    raise exception 'Select and confirm public Record fields' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = actor for update;
  if actor is distinct from expected_owner or not private.record_publication_learner(actor) then
    raise exception 'Scholar authority required' using errcode = '42501';
  end if;
  select a.decision_id into decision from private.record_publication_authority a
    where a.scholar_id = actor and a.revoked_at is null and a.valid_until > now() for share;
  if decision is null then
    raise exception 'Current publication authority required' using errcode = '42501';
  end if;
  select jsonb_object_agg(o.key, o.value) into current_selection
    from private.record_publication_options(actor) o where confirmed ? o.key;
  if current_selection is distinct from confirmed then
    raise exception 'Record fields changed. Preview again before publishing.' using errcode = '22023';
  end if;
  select p.token into current_token from private.record_publications p
    where p.scholar_id = actor and p.revoked_at is null and p.decision_id = decision
      and p.selection = current_selection
      and (p.consent_version = confirm_record_publication.consent_version
        or confirm_record_publication.consent_version = 'record-public-v1');
  if current_token is not null then return current_token; end if;
  update private.record_publications set revoked_at = now() where scholar_id = actor and revoked_at is null;
  insert into private.record_publications(scholar_id, decision_id, selection, consent_version)
    values (actor, decision, current_selection, confirm_record_publication.consent_version)
    returning token into current_token;
  return current_token;
end;
$$;

-- Keep publication authority and the current-source check in the existing
-- options function. Expose dates and a safe source category, never source IDs.
create or replace function public.read_record_publication(link_token uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(
    jsonb_build_object('field', o.field, 'value', o.value)
    || case when p.consent_version = 'record-public-provenance-v1'
       and o.field in ('service_title','service_hours','leadership_title','skill_label','work_title','project_title')
       then jsonb_build_object('provenance', jsonb_build_object(
         'schemaVersion', 'record-publication-provenance.v1',
         'source', case when v.source_reviewed_at is not null then 'reviewed-record-evidence' end,
         'sourceReviewedOn', (v.source_reviewed_at at time zone 'UTC')::date,
         'generatedOn', (p.confirmed_at at time zone 'UTC')::date,
         'engineVersion', p.engine_version
       ))
       else '{}'::jsonb end
    order by o.field, o.key)
    from private.record_publications p
    join private.record_publication_authority a on a.scholar_id = p.scholar_id and a.decision_id = p.decision_id
    cross join lateral private.record_publication_options(p.scholar_id) o
    left join private.record_publication_values v on v.scholar_id = p.scholar_id and v.id::text = o.key
    where p.token = link_token and p.revoked_at is null
      and a.revoked_at is null and a.valid_until > now()
      and private.record_publication_learner(p.scholar_id)
      and p.selection -> o.key = o.value;
$$;
