-- Test-only boundary layered on the persistence rehearsal. All rows are fictional.
-- Deliberately not in migrations, routable from the app, or callable by browser roles.
create table credential_rehearsal.issuer_scope (
  credential_id uuid primary key references public.learning_credentials(id),
  issuer_id uuid not null
);

create table credential_rehearsal.assignments (
  issuer_id uuid not null,
  course_slug text not null,
  principal_id uuid not null,
  duty text not null check (duty in ('steward','reviewer','appeal_reviewer')),
  starts_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > starts_at),
  revoked_at timestamptz,
  primary key (issuer_id, course_slug, principal_id, duty)
);

create table credential_rehearsal.reauth_receipts (
  session_id text primary key,
  principal_id uuid not null,
  verified_at timestamptz not null,
  revoked_at timestamptz
);

create table credential_rehearsal.proposals (
  id uuid primary key,
  credential_id uuid not null references credential_rehearsal.issuer_scope(credential_id),
  proposed_by uuid not null,
  evidence_ref text not null check (length(trim(evidence_ref)) > 0),
  revision integer not null check (revision > 0),
  expected_version integer not null check (expected_version >= 0),
  response_due_at timestamptz not null,
  superseded_at timestamptz,
  conflicted_principals uuid[] not null default '{}',
  action text not null,
  reason text not null,
  check (
    (action = 'withdraw' and reason in ('duplicate_issuance','wrong_recipient','completion_not_recorded','issuance_rule_violation'))
    or (action = 'restore' and reason = 'appeal_upheld')
  )
);

alter table credential_rehearsal.issuer_scope enable row level security;
alter table credential_rehearsal.assignments enable row level security;
alter table credential_rehearsal.reauth_receipts enable row level security;
alter table credential_rehearsal.proposals enable row level security;
revoke all on table credential_rehearsal.issuer_scope, credential_rehearsal.assignments,
  credential_rehearsal.reauth_receipts, credential_rehearsal.proposals from public, anon, authenticated;

create function credential_rehearsal.decide_proposal(
  p_proposal uuid, p_reviewed_revision integer, p_request uuid
) returns table (version integer, current boolean, replayed boolean)
language plpgsql security invoker set search_path = pg_catalog as $$
declare
  actor uuid := auth.uid();
  session_key text := auth.jwt()->>'session_id';
  proposal credential_rehearsal.proposals%rowtype;
  issued_to uuid;
  issuer uuid;
  course text;
  original_proposer uuid;
  original_reviewer uuid;
  proposed_by_grant credential_rehearsal.assignments%rowtype;
  reviewer_grant credential_rehearsal.assignments%rowtype;
  receipt credential_rehearsal.reauth_receipts%rowtype;
  checked_at timestamptz;
begin
  if actor is null or session_key is null or auth.jwt()->>'aal' is distinct from 'aal2'
     or p_request is null or p_reviewed_revision is null then
    raise exception 'Credential decision unavailable' using errcode = '42501';
  end if;

  -- A browser sends IDs and the reviewed version only. The proposal, account identity,
  -- course, issuer, learner, and reason come from locked trusted database/session state.
  select q.* into proposal from credential_rehearsal.proposals q where q.id = p_proposal for share;
  if not found or proposal.revision <> p_reviewed_revision or proposal.superseded_at is not null then
    raise exception 'Credential decision unavailable' using errcode = '42501';
  end if;

  select c.user_id, c.course_slug into issued_to, course
  from public.learning_credentials c where c.id = proposal.credential_id for update;
  if not found or actor = issued_to or proposal.proposed_by = issued_to or actor = proposal.proposed_by
     or actor = any(proposal.conflicted_principals) or proposal.proposed_by = any(proposal.conflicted_principals) then
    raise exception 'Credential decision unavailable' using errcode = '42501';
  end if;

  select i.issuer_id into issuer from credential_rehearsal.issuer_scope i
  where i.credential_id = proposal.credential_id for share;

  if proposal.action = 'restore' then
    select d.proposer_id, d.reviewer_id into original_proposer, original_reviewer
    from credential_rehearsal.decisions d
    where d.credential_id = proposal.credential_id and d.version = proposal.expected_version and d.action = 'withdraw';
    if not found or actor in (original_proposer, original_reviewer) then
      raise exception 'Credential decision unavailable' using errcode = '42501';
    end if;
  end if;

  select a.* into proposed_by_grant from credential_rehearsal.assignments a
  where a.issuer_id = issuer and a.course_slug = course and a.principal_id = proposal.proposed_by and a.duty = 'steward' for share;
  select a.* into reviewer_grant from credential_rehearsal.assignments a
  where a.issuer_id = issuer and a.course_slug = course and a.principal_id = actor
    and a.duty = (case when proposal.action = 'restore' then 'appeal_reviewer' else 'reviewer' end) for share;
  select r.* into receipt from credential_rehearsal.reauth_receipts r
  where r.session_id = session_key and r.principal_id = actor for share;

  checked_at := clock_timestamp();
  if proposed_by_grant.principal_id is null or reviewer_grant.principal_id is null or receipt.principal_id is null
     or proposed_by_grant.revoked_at is not null or reviewer_grant.revoked_at is not null or receipt.revoked_at is not null
     or checked_at < proposed_by_grant.starts_at or checked_at >= proposed_by_grant.expires_at
     or checked_at < reviewer_grant.starts_at or checked_at >= reviewer_grant.expires_at
     or receipt.verified_at > checked_at or receipt.verified_at <= checked_at - interval '5 minutes'
     or proposal.response_due_at > checked_at then
    raise exception 'Credential decision unavailable' using errcode = '42501';
  end if;

  return query select d.version, d.current, d.replayed
  from credential_rehearsal.append_decision(proposal.credential_id, proposal.expected_version, p_request,
    proposal.id, proposal.proposed_by, actor, proposal.action) d;
end;
$$;
revoke all on function credential_rehearsal.decide_proposal(uuid,integer,uuid) from public, anon, authenticated;
