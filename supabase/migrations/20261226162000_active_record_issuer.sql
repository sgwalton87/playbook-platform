-- Preserve both public RPC contracts and the existing independent assignment rules.
-- An old authenticated session must not operate a disabled issuer account.
create or replace function private.assigned_record_decisions()
returns table(scope_id uuid, achievement_title text, evidence_title text, expires_at timestamptz, issued boolean)
language plpgsql security definer stable set search_path='' as $$
begin
  if not exists (
    select 1 from public.profiles p where p.id=auth.uid() and p.is_active is true
  ) then raise insufficient_privilege; end if;
  return query
  select s.id,a.title,e.title,s.expires_at,s.claim_id is not null
    from private.record_issuer_scopes s
    join public.evidence e on e.id=s.evidence_id and e.updated_at=s.evidence_revision
    join public.achievements a on a.id=e.achievement_id and a.updated_at=s.achievement_revision
    join public.playbook_records r on r.id=a.record_id
    left join public.verifications v on v.id=s.claim_id and v.verified_by=s.issuer and v.achievement_id=a.id
   where s.issuer=auth.uid() and r.profile_id<>s.issuer and s.revoked_at is null
     and s.expires_at>statement_timestamp() and e.deleted_at is null and a.deleted_at is null
     and r.status='active' and r.deleted_at is null
     and (s.claim_id is null or (v.status='verified' and v.deleted_at is null))
   order by s.expires_at,s.id;
end $$;

create or replace function private.decide_record_evidence(scope_id uuid, approve boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  scope_row private.record_issuer_scopes;
  target uuid;
  decision uuid;
begin
  -- Serialize deactivation against issuance and withdrawal in this transaction.
  perform 1 from public.profiles p where p.id=actor and p.is_active is true for share;
  if not found then raise insufficient_privilege; end if;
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
