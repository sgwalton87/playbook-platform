-- Assignment is managed independently. Return only the issuer's current scope.
create function private.assigned_record_decisions()
returns table(scope_id uuid, achievement_title text, evidence_title text, expires_at timestamptz, issued boolean)
language sql security definer stable set search_path='' as $$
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
$$;
create function public.assigned_record_decisions()
returns table(scope_id uuid, achievement_title text, evidence_title text, expires_at timestamptz, issued boolean)
language sql security invoker stable set search_path='' as $$
  select * from private.assigned_record_decisions();
$$;
revoke all on function public.assigned_record_decisions(),private.assigned_record_decisions() from public,anon,authenticated;
grant execute on function public.assigned_record_decisions(),private.assigned_record_decisions() to authenticated;
