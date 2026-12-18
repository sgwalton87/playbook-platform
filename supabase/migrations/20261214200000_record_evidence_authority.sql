-- No legacy self-reported claim confers issuer authority. Provision no issuers here.
create table private.record_issuer_scopes (
  id uuid primary key default gen_random_uuid(),
  issuer uuid not null references public.profiles(id) on delete cascade,
  evidence_id uuid not null references public.evidence(id) on delete cascade,
  evidence_revision timestamptz not null,
  achievement_revision timestamptz not null,
  expires_at timestamptz not null check(isfinite(expires_at)),
  revoked_at timestamptz,
  claim_id uuid unique references public.verifications(id) on delete cascade
);
create index record_scope_evidence on private.record_issuer_scopes(evidence_id);
create index record_scope_issuer on private.record_issuer_scopes(issuer);
alter table private.record_issuer_scopes enable row level security;
revoke all on private.record_issuer_scopes from public,anon,authenticated;

-- A browser can request verification but cannot manufacture an issuer or
-- change an issued decision. Existing reported rows remain historical.
create policy claim_request_only on public.verifications as restrictive for insert to authenticated
  with check (status in ('pending','unverified') and verified_by is null and verified_at is null and verifier_role is null);
create policy protect_claim_update on public.verifications as restrictive for update to authenticated
  using (status in ('pending','unverified') and verified_by is null)
  with check (status in ('pending','unverified') and verified_by is null and verified_at is null and verifier_role is null);
create policy protect_claim_delete on public.verifications as restrictive for delete to authenticated
  using (status in ('pending','unverified') and verified_by is null);
create policy prevent_evidence_self_verification on public.evidence as restrictive for insert to authenticated
  with check (verified is false);
create policy protect_evidence_verification on public.evidence as restrictive for update to authenticated
  using (verified is false) with check (verified is false);

create function private.decide_record_evidence(scope_id uuid, approve boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  scope_row private.record_issuer_scopes;
  target uuid;
  decision uuid;
begin
  select * into scope_row from private.record_issuer_scopes
    where id=scope_id and issuer=actor for update;
  if not found or approve is null then raise insufficient_privilege; end if;
  if not approve then
    update private.record_issuer_scopes set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=scope_id;
    update public.verifications set status='unverified',updated_by=actor
      where id=scope_row.claim_id and verified_by=actor and status='verified';
    return scope_row.claim_id;
  end if;
  select a.id into target from public.evidence e join public.achievements a on a.id=e.achievement_id
    join public.playbook_records r on r.id=a.record_id
    where e.id=scope_row.evidence_id and e.updated_at=scope_row.evidence_revision
      and a.updated_at=scope_row.achievement_revision and r.profile_id<>actor
      and e.deleted_at is null and a.deleted_at is null and r.deleted_at is null and r.status='active'
    for update of e,a,r;
  if not found or scope_row.revoked_at is not null or scope_row.expires_at<=clock_timestamp() then
    raise insufficient_privilege;
  end if;
  if scope_row.claim_id is not null then return scope_row.claim_id; end if;
  insert into public.verifications(achievement_id,status,verified_by,verified_at,created_by,updated_by)
    values(target,'verified',actor,clock_timestamp(),actor,actor) returning id into decision;
  update private.record_issuer_scopes set claim_id=decision where id=scope_id;
  return decision;
end $$;

create function private.current_record_evidence()
returns table(evidence_id uuid,claim_id uuid,issued_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id,v.id,v.verified_at from private.record_issuer_scopes s
    join public.verifications v on v.id=s.claim_id and v.verified_by=s.issuer
    join public.evidence e on e.id=s.evidence_id and e.updated_at=s.evidence_revision
    join public.achievements a on a.id=e.achievement_id and a.id=v.achievement_id and a.updated_at=s.achievement_revision
    join public.playbook_records r on r.id=a.record_id
    where r.profile_id=auth.uid() and private.current_user_is_onboarded_learner()
      and s.issuer<>r.profile_id and s.revoked_at is null and s.expires_at>statement_timestamp()
      and v.status='verified' and v.deleted_at is null and e.deleted_at is null
      and a.deleted_at is null and r.deleted_at is null and r.status='active';
$$;
create function public.current_record_evidence()
returns table(evidence_id uuid,claim_id uuid,issued_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.current_record_evidence(); $$;
create function public.decide_record_evidence(scope_id uuid,approve boolean)
returns uuid language sql security invoker set search_path = '' as $$ select private.decide_record_evidence(scope_id,approve); $$;
revoke all on function private.decide_record_evidence(uuid,boolean), public.decide_record_evidence(uuid,boolean),
  private.current_record_evidence(), public.current_record_evidence() from public,anon,authenticated;
grant execute on function private.decide_record_evidence(uuid,boolean), public.decide_record_evidence(uuid,boolean),
  private.current_record_evidence(), public.current_record_evidence() to authenticated;
