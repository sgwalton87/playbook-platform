-- Applicants can send a rejected application back to independent review only.
-- The prior decision remains in verification_review_events.
create function private.resubmit_community_documents(requested_id uuid, expected_revision timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  applicant uuid := auth.uid();
  prior public.community_partner_verification_requests%rowtype;
begin
  if applicant is null or not exists (
    select 1 from public.profiles p where p.id=applicant
      and coalesce(p.profile_mode::text,p.role::text)='other' and p.onboarding_completed is true
  ) then raise insufficient_privilege; end if;

  select * into prior from public.community_partner_verification_requests r
    where r.id=requested_id and r.partner_user_id=applicant for update;
  if not found then raise insufficient_privilege; end if;
  if prior.updated_at is distinct from expected_revision
    or prior.status not in ('rejected','pending')
    or prior.service_scope_status not in ('rejected','pending')
    or (prior.status <> 'rejected' and prior.service_scope_status <> 'rejected')
  then raise exception 'Review state changed' using errcode='P0001'; end if;

  if not exists (
    select 1 from storage.objects o where o.bucket_id='community-verification-evidence'
      and o.name ~ ('^'||applicant::text||'/organization-[a-f0-9-]{36}[.](pdf|png|jpg|webp)$')
      and o.created_at > greatest(prior.reviewed_at,prior.updated_at)
      and (o.metadata->>'mimetype') in ('application/pdf','image/jpeg','image/png','image/webp')
      and (o.metadata->>'size')::bigint between 1 and 5242880
  ) then raise exception 'New evidence required' using errcode='23514'; end if;

  update public.community_partner_verification_requests
    set status='pending', service_scope_status='pending', submitted_at=now(), updated_at=now(),
        reviewed_at=null, review_notes=null
    where id=prior.id;
  return true;
end $$;
revoke all on function private.resubmit_community_documents(uuid,timestamptz) from public,anon,authenticated;
grant execute on function private.resubmit_community_documents(uuid,timestamptz) to authenticated;
create function public.resubmit_community_documents(requested_id uuid, expected_revision timestamptz)
returns boolean language sql security invoker set search_path = ''
as $$ select private.resubmit_community_documents(requested_id,expected_revision); $$;
revoke all on function public.resubmit_community_documents(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.resubmit_community_documents(uuid,timestamptz) to authenticated;
