-- Isolated M40 storage rehearsal only. Never run as a production migration.
-- The caller is the fixture owner after policy checks; this does not authorize a user.
create schema credential_rehearsal;
revoke all on schema credential_rehearsal from public, anon, authenticated;

create table credential_rehearsal.decisions (
  credential_id uuid not null references public.learning_credentials(id),
  version integer not null check (version > 0),
  request_id uuid not null unique,
  proposal_id uuid not null unique,
  proposer_id uuid not null,
  reviewer_id uuid not null check (reviewer_id <> proposer_id),
  action text not null check (action in ('withdraw', 'restore')),
  decided_at timestamptz not null default clock_timestamp(),
  primary key (credential_id, version)
);
alter table credential_rehearsal.decisions enable row level security;
revoke all on table credential_rehearsal.decisions from public, anon, authenticated;

create function credential_rehearsal.reject_rewrite() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  raise exception 'Credential decision history cannot be rewritten' using errcode = '55000';
end;
$$;
revoke all on function credential_rehearsal.reject_rewrite() from public, anon, authenticated;
create trigger immutable_decisions before update or delete on credential_rehearsal.decisions
for each row execute function credential_rehearsal.reject_rewrite();
create trigger immutable_decisions_no_truncate before truncate on credential_rehearsal.decisions
for each statement execute function credential_rehearsal.reject_rewrite();

create function credential_rehearsal.append_decision(
  p_credential uuid, p_expected_version integer, p_request uuid, p_proposal uuid,
  p_proposer uuid, p_reviewer uuid, p_action text
) returns table (version integer, current boolean, replayed boolean)
language plpgsql security invoker set search_path = pg_catalog as $$
declare
  prior credential_rehearsal.decisions%rowtype;
  last_version integer;
  last_action text;
begin
  if p_credential is null or p_expected_version is null or p_expected_version < 0 or
     p_request is null or p_proposal is null or p_proposer is null or
     p_reviewer is null or p_proposer = p_reviewer or p_action is null or
     p_action not in ('withdraw', 'restore') then
    raise exception 'Invalid credential decision' using errcode = '22023';
  end if;

  -- Serialize decisions on the stable issuance row; this takes no write to that row.
  perform 1 from public.learning_credentials c where c.id = p_credential for update;
  if not found then
    raise exception 'Credential unavailable' using errcode = 'P0002';
  end if;

  select d.version, d.action into last_version, last_action
  from credential_rehearsal.decisions d where d.credential_id = p_credential
  order by d.version desc limit 1;

  select d.* into prior from credential_rehearsal.decisions d where d.request_id = p_request;
  if found then
    if (prior.credential_id, prior.version - 1, prior.proposal_id, prior.proposer_id, prior.reviewer_id, prior.action)
       is distinct from (p_credential, p_expected_version, p_proposal, p_proposer, p_reviewer, p_action) then
      raise exception 'Credential decision request conflict' using errcode = '22023';
    end if;
    -- Replay acknowledges the original write, but reports today's standing.
    return query select prior.version, not coalesce(last_action = 'withdraw', false), true;
    return;
  end if;

  if coalesce(last_version, 0) <> p_expected_version then
    raise exception 'Credential decision version conflict' using errcode = '40001';
  end if;
  if (p_action = 'restore' and last_action is distinct from 'withdraw') or
     (p_action = 'withdraw' and last_action = 'withdraw') then
    raise exception 'Invalid credential decision transition' using errcode = '22023';
  end if;
  insert into credential_rehearsal.decisions
    (credential_id, version, request_id, proposal_id, proposer_id, reviewer_id, action)
  values
    (p_credential, p_expected_version + 1, p_request, p_proposal, p_proposer, p_reviewer, p_action);
  return query select p_expected_version + 1, p_action = 'restore', false;
end;
$$;
revoke all on function credential_rehearsal.append_decision(uuid, integer, uuid, uuid, uuid, uuid, text)
from public, anon, authenticated;

-- Owner-scoped read contract for the isolated rehearsal; never expose raw case information.
-- History and eligibility are two presentations of this same statement snapshot.
create function credential_rehearsal.owner_credential_status()
returns table (credential_id uuid, issued_at timestamptz, current_status text, status_version integer, status_since timestamptz)
language sql stable security invoker set search_path = pg_catalog as $$
  select c.id, c.issued_at,
         case when event.action = 'withdraw' then 'withdrawn' else 'active' end,
         coalesce(event.version, 0), coalesce(event.decided_at, c.issued_at)
  from public.learning_credentials c
  left join lateral (
    select d.action, d.version, d.decided_at from credential_rehearsal.decisions d
    where d.credential_id = c.id order by d.version desc limit 1
  ) event on true
  where c.user_id = (select auth.uid());
$$;
revoke all on function credential_rehearsal.owner_credential_status() from public, anon, authenticated;
