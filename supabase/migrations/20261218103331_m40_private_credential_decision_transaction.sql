-- M40: dormant internal transaction. No public API, app grants, or active rollout.
begin;

create table credential_governance.decision_switch (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into credential_governance.decision_switch (enabled) values (false);

-- Do not create restrictive FKs into existing student/issuance tables. The
-- transaction locks and checks the actual issuance. Retention and authorized
-- purge of the separate governance records must be approved before enabling.
create table credential_governance.credential_issuer_bindings (
  credential_id uuid primary key,
  issuer_id uuid not null
);

create table credential_governance.decision_proposals (
  id uuid primary key,
  credential_id uuid not null references credential_governance.credential_issuer_bindings (credential_id),
  proposed_by uuid not null,
  revision integer not null check (revision > 0),
  expected_version integer not null check (expected_version >= 0),
  evidence_ref uuid not null,
  policy_version text not null check (length(trim(policy_version)) between 1 and 80),
  notice_delivered_at timestamptz not null,
  response_due_at timestamptz not null check (response_due_at >= notice_delivered_at),
  superseded_at timestamptz,
  conflicted_principals uuid[] not null default '{}',
  action text not null,
  reason text not null,
  check (
    (action = 'withdraw' and reason in ('duplicate_issuance','wrong_recipient','completion_not_recorded','issuance_rule_violation'))
    or (action = 'restore' and reason = 'appeal_upheld')
  )
);

create table credential_governance.credential_decisions (
  credential_id uuid not null references credential_governance.credential_issuer_bindings (credential_id),
  version integer not null check (version > 0),
  request_id uuid not null unique,
  proposal_id uuid not null unique references credential_governance.decision_proposals (id),
  proposal_revision integer not null check (proposal_revision > 0),
  issuer_id uuid not null,
  course_slug text not null,
  proposer_id uuid not null,
  reviewer_id uuid not null check (reviewer_id <> proposer_id),
  evidence_ref uuid not null,
  policy_version text not null,
  action text not null check (action in ('withdraw','restore')),
  reason text not null,
  decided_at timestamptz not null default clock_timestamp(),
  primary key (credential_id, version)
);

alter table credential_governance.decision_switch enable row level security;
alter table credential_governance.credential_issuer_bindings enable row level security;
alter table credential_governance.decision_proposals enable row level security;
alter table credential_governance.credential_decisions enable row level security;
revoke all on table credential_governance.decision_switch, credential_governance.credential_issuer_bindings,
  credential_governance.decision_proposals, credential_governance.credential_decisions
from public, anon, authenticated, service_role;

create function credential_governance.reject_decision_rewrite() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  raise exception 'Credential decision history cannot be rewritten' using errcode = '55000';
end;
$$;
revoke all on function credential_governance.reject_decision_rewrite() from public, anon, authenticated, service_role;
create trigger credential_decisions_no_rewrite before update or delete on credential_governance.credential_decisions
for each row execute function credential_governance.reject_decision_rewrite();
create trigger credential_decisions_no_truncate before truncate on credential_governance.credential_decisions
for each statement execute function credential_governance.reject_decision_rewrite();

create function credential_governance.record_review(
  p_proposal uuid, p_reviewed_revision integer, p_request uuid
) returns table (decision_version integer, current_status text, replayed boolean)
language plpgsql security invoker set search_path = pg_catalog as $$
declare
  enable_decision boolean;
  proposal credential_governance.decision_proposals%rowtype;
  steward credential_governance.staff_assignments%rowtype;
  previous credential_governance.credential_decisions%rowtype;
  receipt credential_governance.credential_decisions%rowtype;
  learner uuid;
  course text;
  issuer uuid;
  reviewer uuid;
  checked_at timestamptz;
begin
  -- Cover even the privileged maintenance path with a dormant, locked switch.
  select f.enabled into enable_decision from credential_governance.decision_switch f where f.singleton for share;
  if enable_decision is distinct from true or p_request is null or p_reviewed_revision is null then
    raise exception 'Credential review unavailable' using errcode = '42501';
  end if;

  select q.* into proposal from credential_governance.decision_proposals q where q.id = p_proposal for share;
  if not found or proposal.revision <> p_reviewed_revision or proposal.superseded_at is not null then
    raise exception 'Credential review unavailable' using errcode = '42501';
  end if;

  -- Serialize all status decisions for this issuance. Read history after acquiring the lock.
  select c.user_id,c.course_slug into learner,course
  from public.learning_credentials c where c.id = proposal.credential_id for update;
  if not found then
    raise exception 'Credential review unavailable' using errcode = '42501';
  end if;

  select i.issuer_id into issuer from credential_governance.credential_issuer_bindings i
  where i.credential_id = proposal.credential_id for share;
  select a.* into steward from credential_governance.staff_assignments a
  where a.issuer_id = issuer and a.course_slug = course and a.principal_id = proposal.proposed_by
    and a.duty = 'steward' for share;
  reviewer := credential_governance.lock_verified_reviewer(
    issuer, course, case when proposal.action = 'restore' then 'appeal_reviewer' else 'reviewer' end
  );

  checked_at := clock_timestamp();
  if reviewer is null or reviewer = learner or reviewer = proposal.proposed_by or proposal.proposed_by = learner
     or reviewer = any(proposal.conflicted_principals) or proposal.proposed_by = any(proposal.conflicted_principals)
     or steward.principal_id is null or steward.revoked_at is not null or checked_at < steward.starts_at
     or checked_at >= steward.expires_at or checked_at < proposal.response_due_at then
    raise exception 'Credential review unavailable' using errcode = '42501';
  end if;

  if proposal.action = 'restore' and not exists (
    select 1 from credential_governance.credential_decisions d
    where d.credential_id = proposal.credential_id and d.version = proposal.expected_version
      and d.action = 'withdraw' and reviewer not in (d.proposer_id,d.reviewer_id)
  ) then
    raise exception 'Credential review unavailable' using errcode = '42501';
  end if;

  select d.* into previous from credential_governance.credential_decisions d
  where d.credential_id = proposal.credential_id order by d.version desc limit 1;
  select d.* into receipt from credential_governance.credential_decisions d where d.request_id = p_request;
  if found then
    if (receipt.proposal_id, receipt.proposal_revision, receipt.reviewer_id)
       is distinct from (proposal.id, proposal.revision, reviewer) then
      raise exception 'Credential review request conflict' using errcode = '22023';
    end if;
    return query select receipt.version, case when previous.action = 'withdraw' then 'withdrawn' else 'active' end, true;
    return;
  end if;

  if coalesce(previous.version,0) <> proposal.expected_version then
    raise exception 'Credential standing changed' using errcode = '40001';
  end if;
  if (proposal.action = 'withdraw' and previous.action = 'withdraw') or
     (proposal.action = 'restore' and previous.action is distinct from 'withdraw') then
    raise exception 'Credential review unavailable' using errcode = '42501';
  end if;
  insert into credential_governance.credential_decisions
    (credential_id, version, request_id, proposal_id, proposal_revision, issuer_id, course_slug,
     proposer_id, reviewer_id, evidence_ref, policy_version, action, reason)
  values (proposal.credential_id, proposal.expected_version + 1, p_request, proposal.id,
          proposal.revision, issuer, course, proposal.proposed_by, reviewer, proposal.evidence_ref,
          proposal.policy_version, proposal.action, proposal.reason);

  return query select proposal.expected_version + 1,
    case when proposal.action = 'withdraw' then 'withdrawn' else 'active' end, false;
end;
$$;
revoke all on function credential_governance.record_review(uuid,integer,uuid) from public, anon, authenticated, service_role;

commit;
