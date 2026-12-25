-- Historical receipt lookup only. A recorded decision is NOT proof of current authority.
-- Keep mutable review operations and the draft/PDF access guards unchanged.
-- This RPC is the narrow Data API boundary for the private immutable evidence tables.
create function public.institutional_quote_decision_receipt(capability text,review_capability text,op text,p jsonb)
returns jsonb language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
 u uuid:=auth.uid();
 qid text:=p->>'quote_id';
 raw_version text:=p->>'quote_version';
 rev integer;
 receipt jsonb;
begin
 if u is null or capability is not distinct from review_capability
 or not exists(select 1 from institutional_contracts.gate where key_hash=pg_catalog.sha256(pg_catalog.convert_to(capability,'UTF8')))
 or not exists(select 1 from institutional_contracts.quote_review_gate where key_hash=pg_catalog.sha256(pg_catalog.convert_to(review_capability,'UTF8')))
 or not exists(select 1 from institutional_contracts.operators o join public.profiles pr on pr.id=o.user_id
              join institutional_contracts.quote_reviewers rr on rr.user_id=o.user_id
              where o.user_id=u and pr.is_active is true and pr.role::text in ('admin','founder'))
 then raise insufficient_privilege; end if;
 if op is distinct from 'receipt' or pg_catalog.jsonb_typeof(p) is distinct from 'object'
 or (select count(*) from pg_catalog.jsonb_object_keys(p))<>2
 or pg_catalog.jsonb_typeof(p->'quote_id') is distinct from 'string' or qid is null or qid !~ '^[a-zA-Z0-9_-]{1,64}$' or raw_version is null or raw_version !~ '^[1-9][0-9]{0,9}$'
 or pg_catalog.jsonb_typeof(p->'quote_version') is distinct from 'number'
 then raise insufficient_privilege; end if;
 if raw_version::numeric>2147483647 then raise insufficient_privilege; end if;
 rev:=raw_version::integer;
 -- The immutable request, not the current quote, identifies the decided revision.
 -- Only the original, still-authorized reviewer can read their own recorded result.
 select pg_catalog.jsonb_build_object('status','receipt_recorded','decision',d.decision,
  'quoteId',r.quote_id,'quoteVersion',r.quote_version,'requestId',r.id,
  'draftDigest',r.draft_digest,'decidedAt',d.decided_at,
  'sendAllowed',false,'signAllowed',false,'invoiceAllowed',false,'activationAllowed',false)
 into receipt
 from institutional_contracts.quote_review_requests r join institutional_contracts.quote_review_decisions d on d.request_id=r.id
 where r.quote_id=qid and r.quote_version=rev and d.reviewer_id=u and r.requested_by<>u
 and r.draft_digest=institutional_contracts.quote_fingerprint(r.draft_snapshot);
 -- No distinction between absent, pending, or a decision made by another identity.
 return coalesce(receipt,pg_catalog.jsonb_build_object('status','receipt_unavailable',
 'sendAllowed',false,'signAllowed',false,'invoiceAllowed',false,'activationAllowed',false));
end $$;
revoke all on function public.institutional_quote_decision_receipt(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.institutional_quote_decision_receipt(text,text,text,jsonb) to authenticated;
