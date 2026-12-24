-- Internal quote approval for counsel-draft preparation ONLY. No signer invitation/send/contract execution.
-- Existing approved/current rows stay intact; no implicit amendment or supersession.
alter table institutional_contracts.quotes add column draft_author uuid references public.profiles(id);
-- Set only for future inserts; existing rows cannot be attributed to an inferred author.
alter table institutional_contracts.quotes alter column draft_author set default auth.uid();

create table institutional_contracts.quote_review_gate(
 singleton boolean primary key default true check(singleton), key_hash bytea not null check(octet_length(key_hash)=32));
create table institutional_contracts.quote_reviewers(user_id uuid primary key references public.profiles(id));
create table institutional_contracts.quote_authority_verifiers(user_id uuid primary key references public.profiles(id));
create table institutional_contracts.quote_review_requests(
 id uuid primary key default gen_random_uuid(), quote_id text not null, quote_version integer not null,
 draft_digest text not null check(draft_digest ~ '^[a-f0-9]{64}$'),
 draft_snapshot jsonb not null check(jsonb_typeof(draft_snapshot)='object' and encode(sha256(convert_to(draft_snapshot::text,'UTF8')),'hex')=draft_digest),
 requested_by uuid not null references public.profiles(id),
 requested_at timestamptz not null default clock_timestamp(), unique(quote_id,quote_version),
 foreign key(quote_id,quote_version) references institutional_contracts.quotes);
-- An independently authorized PRIVATE provisioner must insert an evidence record after actual review;
-- there is deliberately no web/API provisioning operation, automatic proof, seed or real authority grant.
create table institutional_contracts.quote_authorities(
 id uuid primary key default gen_random_uuid(), quote_id text not null, quote_version integer not null,
 draft_digest text not null check(draft_digest ~ '^[a-f0-9]{64}$'), verifier_id uuid not null references public.profiles(id),
 verified_at timestamptz not null, expires_at timestamptz not null check(expires_at>verified_at),
 private_evidence_ref text not null, customer_authority_ref text not null, provider_authority_ref text not null, payer_authority_ref text not null,
 contract_id text not null check(contract_id ~ '^[a-zA-Z0-9_-]{1,64}$'), contract_version integer not null check(contract_version=1),
 fields jsonb not null check(jsonb_typeof(fields)='object'),
 unique(quote_id,quote_version), foreign key(quote_id,quote_version) references institutional_contracts.quotes);
create table institutional_contracts.quote_authority_revocations(
 authority_id uuid primary key references institutional_contracts.quote_authorities(id),
 revoked_by uuid not null references public.profiles(id), revoked_at timestamptz not null default clock_timestamp());
create table institutional_contracts.quote_review_decisions(
 request_id uuid primary key references institutional_contracts.quote_review_requests(id),
 reviewer_id uuid not null references public.profiles(id), decided_at timestamptz not null default clock_timestamp(),
 decision text not null check(decision in ('approved_for_draft','returned_for_revision')),
 authority_id uuid references institutional_contracts.quote_authorities(id), authority_digest text, approved_digest text,
 check((decision='approved_for_draft' and authority_id is not null and authority_digest is not null and approved_digest is not null and authority_digest ~ '^[a-f0-9]{64}$' and approved_digest ~ '^[a-f0-9]{64}$')
 or (decision='returned_for_revision' and authority_id is null and authority_digest is null and approved_digest is null)));
alter table institutional_contracts.quote_review_gate enable row level security;
alter table institutional_contracts.quote_reviewers enable row level security;
alter table institutional_contracts.quote_authority_verifiers enable row level security;
alter table institutional_contracts.quote_review_requests enable row level security;
alter table institutional_contracts.quote_authorities enable row level security;
alter table institutional_contracts.quote_authority_revocations enable row level security;
alter table institutional_contracts.quote_review_decisions enable row level security;
revoke all on all tables in schema institutional_contracts from public,anon,authenticated;
create trigger immutable_quote_request before update or delete on institutional_contracts.quote_review_requests
for each row execute function institutional_contracts.refuse_template_mutation();
create trigger immutable_quote_authority before update or delete on institutional_contracts.quote_authorities
for each row execute function institutional_contracts.refuse_template_mutation();
create trigger immutable_quote_authority_revocation before update or delete on institutional_contracts.quote_authority_revocations
for each row execute function institutional_contracts.refuse_template_mutation();
create trigger immutable_quote_decision before update or delete on institutional_contracts.quote_review_decisions
for each row execute function institutional_contracts.refuse_template_mutation();

create function institutional_contracts.quote_fingerprint(payload jsonb) returns text
language sql immutable strict set search_path=pg_catalog
as $$select encode(sha256(convert_to(payload::text,'UTF8')),'hex')$$;
revoke all on function institutional_contracts.quote_fingerprint(jsonb) from public,anon,authenticated;
create function institutional_contracts.quote_clean_text(value text, max_length integer) returns boolean
language sql immutable set search_path=pg_catalog
as $$select coalesce(length(value) between 1 and max_length and trim(value)=value and value !~ '[[:cntrl:]{}]',false)$$;
revoke all on function institutional_contracts.quote_clean_text(text,integer) from public,anon,authenticated;

-- This constructs (not certifies) an exact internal approved-for-draft snapshot.
-- All verified assertions come from the separate private evidence record, never from intake flags or HTTP fields.
create function institutional_contracts.quote_review_candidate(q institutional_contracts.quotes,a institutional_contracts.quote_authorities,t institutional_contracts.templates)
returns jsonb language plpgsql set search_path=pg_catalog,institutional_contracts as $$
declare d jsonb:=q.snapshot; k text; val text; required_key text; placeholder_keys text[]; derived text[]:=array[
 'provider_signer_name','provider_signer_title','customer_legal_name','customer_signer_name','customer_signer_title',
 'customer_signer_name_and_role','payer_legal_name','payer_authorized_contact','billing_entity_and_payer',
 'contract_id','contract_version','quote_id','quote_version','license_fee','implementation_fee','optional_services_fee',
 'discounts_or_sponsorship','applicable_taxes','contract_total'];
 unsigned text[]:=array['provider_signature','provider_signature_date','customer_signature','customer_signature_date','payer_signature_or_acknowledgement','payer_date','customer_acceptance_person_and_date','release_approval_reference'];
 total bigint;
begin
 if q.draft_author is null or q.approved or q.current_revision or d->>'status' is distinct from 'draft' or d->'current' is distinct from 'false'::jsonb
 or d->>'quote_id' is distinct from q.quote_id or d->>'quote_version' is distinct from q.quote_version::text
 or d->>'currency' is distinct from 'USD' or t.version is distinct from d->>'template_version' or t.digest is distinct from d->>'template_digest'
 or t.state is distinct from 'attorney_review' or a.quote_id is distinct from q.quote_id or a.quote_version is distinct from q.quote_version
 or a.draft_digest is distinct from institutional_contracts.quote_fingerprint(d)
 or a.verifier_id is not distinct from q.draft_author
 or d->'signer'->'verified' is distinct from 'false'::jsonb or d->'provider_signer'->'verified' is distinct from 'false'::jsonb or d->'payer'->'verified' is distinct from 'false'::jsonb
 or d->'signer'->>'entity' is distinct from d->>'customer_legal_name' then raise insufficient_privilege; end if;
 foreach val in array array[d->>'customer_legal_name',d->'signer'->>'name',d->'signer'->>'title',d->'signer'->>'email',
 d->'provider_signer'->>'name',d->'provider_signer'->>'title',d->'payer'->>'legal_name',d->'payer'->>'contact',
 a.private_evidence_ref,a.customer_authority_ref,a.provider_authority_ref,a.payer_authority_ref] loop
  if not institutional_contracts.quote_clean_text(val,2000) then raise insufficient_privilege; end if;
 end loop;
 if lower(d->'signer'->>'email')=lower(d->'payer'->>'contact') or d->'signer'->>'email' !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$'
 or d->'payer'->>'contact' !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' then raise insufficient_privilege; end if;
 foreach k in array array['license_cents','implementation_cents','services_cents','discount_cents','tax_cents','total_cents'] loop
  if jsonb_typeof(d->k) is distinct from 'number' or d->>k !~ '^[0-9]+$' or (d->>k)::numeric not between 0 and 10000000000 then raise insufficient_privilege; end if;
 end loop;
 total:=(d->>'license_cents')::bigint+(d->>'implementation_cents')::bigint+(d->>'services_cents')::bigint;
 if (d->>'discount_cents')::bigint>total or total-(d->>'discount_cents')::bigint+(d->>'tax_cents')::bigint is distinct from (d->>'total_cents')::bigint
 or (d->>'total_cents')::bigint<1 then raise insufficient_privilege; end if;
 select coalesce(array_agg(distinct m[1]),array[]::text[]) into placeholder_keys from regexp_matches(t.body,'\{\{([a-z_]+)\}\}','g') m;
 if not array['quote_id','quote_version','contract_id','contract_version','customer_legal_name','customer_signer_name','provider_signer_name','payer_legal_name','contract_total']::text[] <@ placeholder_keys
 or regexp_replace(t.body,'\{\{[a-z_]+\}\}','','g') ~ '\{\{|\}\}' then raise insufficient_privilege; end if;
 if jsonb_typeof(a.fields) is distinct from 'object' then raise insufficient_privilege; end if;
 for k in select jsonb_object_keys(a.fields) loop
  if not k=any(placeholder_keys) or k=any(derived) or k=any(unsigned) or jsonb_typeof(a.fields->k) is distinct from 'string'
  or not institutional_contracts.quote_clean_text(a.fields->>k,2000) then raise insufficient_privilege; end if;
 end loop;
 foreach required_key in array placeholder_keys loop
  if not required_key=any(derived) and not required_key=any(unsigned) and not a.fields ? required_key then raise insufficient_privilege; end if;
 end loop;
 return d || jsonb_build_object('status','approved','current',true,'seller','Playbook Series Inc.','contract_id',a.contract_id,'contract_version',a.contract_version,
 'signer',(d->'signer') || jsonb_build_object('verified',true,'authority_ref',a.customer_authority_ref),
 'provider_signer',(d->'provider_signer') || jsonb_build_object('entity','Playbook Series Inc.','verified',true,'authority_ref',a.provider_authority_ref),
 'payer',(d->'payer') || jsonb_build_object('verified',true,'authority_ref',a.payer_authority_ref),'fields',a.fields);
end $$;
revoke all on function institutional_contracts.quote_review_candidate(institutional_contracts.quotes,institutional_contracts.quote_authorities,institutional_contracts.templates) from public,anon,authenticated;

-- Neither reviewer designation nor verifier designation alone implies real evidence.
-- Default-deny: no review access without both private capability hashes, current operator, and role.
create function public.institutional_quote_review_command(capability text,review_capability text,op text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,institutional_contracts set timezone='UTC' as $$
declare
 u uuid:=auth.uid(); q institutional_contracts.quotes; t institutional_contracts.templates; r institutional_contracts.quote_review_requests;
 a institutional_contracts.quote_authorities; v institutional_contracts.quote_review_decisions;
 qid text:=p->>'quote_id'; rev integer; dd text; ad text; cd text; candidate jsonb; reviewer boolean; raw_version text:=p->>'quote_version';
begin
 if capability is not distinct from review_capability or not exists(select 1 from institutional_contracts.gate where key_hash=sha256(convert_to(capability,'UTF8')))
 or not exists(select 1 from institutional_contracts.quote_review_gate where key_hash=sha256(convert_to(review_capability,'UTF8'))) then raise insufficient_privilege; end if;
 perform 1 from institutional_contracts.operators o join public.profiles pr on pr.id=o.user_id
 where o.user_id=u and pr.is_active is true and pr.role::text in ('admin','founder') for share of o,pr;
 if not found then raise insufficient_privilege; end if;
 perform 1 from institutional_contracts.quote_reviewers where user_id=u for share;
 reviewer:=found;
 if op='list' then
  if not reviewer or p is distinct from '{}'::jsonb then raise insufficient_privilege; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x."requestedAt",x."requestId") from (
   select rq.id as "requestId",rq.quote_id as "quoteId",rq.quote_version as "quoteVersion",rq.draft_digest as "draftDigest",rq.requested_at as "requestedAt",
   (qq.snapshot->>'total_cents')::bigint as "totalCents"
   from institutional_contracts.quote_review_requests rq join institutional_contracts.quotes qq using(quote_id,quote_version)
   where rq.requested_by<>u and qq.draft_author<>u and not qq.approved and not qq.current_revision and qq.snapshot->>'status'='draft'
   and rq.draft_digest=institutional_contracts.quote_fingerprint(qq.snapshot) and rq.draft_snapshot=qq.snapshot
   and not exists(select 1 from institutional_contracts.quotes newer where newer.quote_id=qq.quote_id and newer.quote_version>qq.quote_version)
   and not exists(select 1 from institutional_contracts.quote_review_decisions d where d.request_id=rq.id)
   order by rq.requested_at,rq.id limit 100
  ) x),'[]'::jsonb);
 end if;
 if qid is null or qid !~ '^[a-zA-Z0-9_-]{1,64}$' or raw_version is null or raw_version !~ '^[1-9][0-9]{0,9}$'
 or raw_version::numeric>2147483647 or jsonb_typeof(p->'quote_version') is distinct from 'number' then raise insufficient_privilege; end if;
 rev:=raw_version::integer;
 -- Same key as intake. Requests, revisions and approvals cannot race.
 perform pg_advisory_xact_lock(hashtextextended(qid,0));
 select * into q from institutional_contracts.quotes where quote_id=qid order by quote_version desc limit 1 for update;
 if not found or q.quote_version<>rev or q.draft_author is null or q.approved or q.current_revision or q.snapshot->>'status' is distinct from 'draft' or q.snapshot->'current' is distinct from 'false'::jsonb then raise insufficient_privilege; end if;
 -- The currently supported first-approval path must NEVER retire a prior approval.
 if exists(select 1 from institutional_contracts.quotes old where old.quote_id=qid and (old.current_revision or old.approved)) then raise insufficient_privilege; end if;
 dd:=institutional_contracts.quote_fingerprint(q.snapshot);
 select * into r from institutional_contracts.quote_review_requests where quote_id=qid and quote_version=rev;
 if op='draft' then
  if q.draft_author<>u or (select count(*) from jsonb_object_keys(p))<>2 then raise insufficient_privilege; end if;
  return jsonb_build_object('quoteId',qid,'quoteVersion',rev,'draftDigest',dd,'draft',q.snapshot->'intake','totalCents',(q.snapshot->>'total_cents')::bigint,
   'templateDigest',q.snapshot->>'template_digest','requestId',r.id,'status',coalesce((select decision from institutional_contracts.quote_review_decisions where request_id=r.id),case when r.id is null then 'unrequested' else 'review_requested' end));
 end if;
 if p->>'draft_digest' is distinct from dd then raise insufficient_privilege; end if;
 if op='request' then
  if q.draft_author<>u or (select count(*) from jsonb_object_keys(p))<>3 then raise insufficient_privilege; end if;
  if r.id is null then
   insert into institutional_contracts.quote_review_requests(quote_id,quote_version,draft_digest,draft_snapshot,requested_by) values(qid,rev,dd,q.snapshot,u) returning * into r;
  end if;
  if r.requested_by<>u or r.draft_digest<>dd or r.draft_snapshot is distinct from q.snapshot or exists(select 1 from institutional_contracts.quote_review_decisions where request_id=r.id) then raise insufficient_privilege; end if;
  return jsonb_build_object('requestId',r.id,'quoteId',qid,'quoteVersion',rev,'draftDigest',dd,'status','review_requested','sendAllowed',false);
 end if;
 if not reviewer or r.id is null or r.requested_by=u or q.draft_author=u or r.requested_by<>q.draft_author
 or r.draft_digest<>dd or r.draft_snapshot is distinct from q.snapshot or p->>'request_id' is distinct from r.id::text then raise insufficient_privilege; end if;
 perform 1 from institutional_contracts.operators o join public.profiles pr on pr.id=o.user_id
 where o.user_id=q.draft_author and pr.is_active and pr.role::text in ('admin','founder') for share of o,pr;
 if not found then raise insufficient_privilege; end if;
 if exists(select 1 from institutional_contracts.quote_review_decisions where request_id=r.id) then raise insufficient_privilege; end if;
 if op='return' then
  if (select count(*) from jsonb_object_keys(p))<>4 then raise insufficient_privilege; end if;
  insert into institutional_contracts.quote_review_decisions(request_id,reviewer_id,decision) values(r.id,u,'returned_for_revision');
  return jsonb_build_object('requestId',r.id,'status','returned_for_revision','sendAllowed',false);
 end if;
 if op not in ('inspect','approve') then raise insufficient_privilege; end if;
 -- Lock evidence so revocation cannot be inserted midway through this approval.
 select * into a from institutional_contracts.quote_authorities where quote_id=qid and quote_version=rev for update;
 if found then
  perform 1 from institutional_contracts.quote_authority_verifiers av join public.profiles ap on ap.id=av.user_id
  where av.user_id=a.verifier_id and ap.is_active and ap.role::text in ('admin','founder') for share of av,ap;
  if not found or a.verifier_id in(u,q.draft_author) or a.draft_digest<>dd or a.verified_at>clock_timestamp() or a.expires_at<=clock_timestamp()
   or exists(select 1 from institutional_contracts.quote_authority_revocations x where x.authority_id=a.id) then a.id:=null; end if;
 end if;
 if a.id is not null then
  select * into t from institutional_contracts.templates where version=q.snapshot->>'template_version' and digest=q.snapshot->>'template_digest' for share;
  if found then
   begin candidate:=institutional_contracts.quote_review_candidate(q,a,t);
   exception when insufficient_privilege then candidate:=null; end;
  end if;
 end if;
 if op='inspect' then
  if (select count(*) from jsonb_object_keys(p))<>4 then raise insufficient_privilege; end if;
  return jsonb_build_object('requestId',r.id,'quoteId',qid,'quoteVersion',rev,'draftDigest',dd,'draft',q.snapshot->'intake',
   'totalCents',(q.snapshot->>'total_cents')::bigint,'templateDigest',q.snapshot->>'template_digest','status',case when candidate is null then 'authority_not_ready' else 'ready_for_independent_review' end,
   'candidate',candidate,'authority',case when candidate is not null then to_jsonb(a) else null end,
   'authorityDigest',case when candidate is not null then institutional_contracts.quote_fingerprint(to_jsonb(a)) else null end,
   'approvedDigest',case when candidate is not null then institutional_contracts.quote_fingerprint(candidate) else null end,'sendAllowed',false);
 end if;
 if candidate is null or (select count(*) from jsonb_object_keys(p))<>7 then raise insufficient_privilege; end if;
 ad:=institutional_contracts.quote_fingerprint(to_jsonb(a)); cd:=institutional_contracts.quote_fingerprint(candidate);
 if p->>'authority_id' is distinct from a.id::text or p->>'authority_digest' is distinct from ad or p->>'approved_digest' is distinct from cd then raise insufficient_privilege; end if;
 -- Explicit first contract only. Preserve all approved history/current entries.
 perform pg_advisory_xact_lock(hashtextextended(a.contract_id,1));
 if exists(select 1 from institutional_contracts.quotes old where old.approved and old.snapshot->>'contract_id'=a.contract_id) then raise insufficient_privilege; end if;
 if a.expires_at<=clock_timestamp() then raise insufficient_privilege; end if;
 insert into institutional_contracts.quote_review_decisions(request_id,reviewer_id,decision,authority_id,authority_digest,approved_digest)
 values(r.id,u,'approved_for_draft',a.id,ad,cd);
 update institutional_contracts.quotes set snapshot=candidate,approved=true,current_revision=true
 where quote_id=qid and quote_version=rev and not approved and not current_revision and institutional_contracts.quote_fingerprint(snapshot)=dd;
 if not found then raise insufficient_privilege; end if;
 return jsonb_build_object('requestId',r.id,'quoteId',qid,'quoteVersion',rev,'draftDigest',dd,'authorityDigest',ad,'approvedDigest',cd,
 'status','approved_for_draft','sendAllowed',false,'signAllowed',false,'invoiceAllowed',false,'activationAllowed',false);
end $$;
revoke all on function public.institutional_quote_review_command(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.institutional_quote_review_command(text,text,text,jsonb) to authenticated;

-- Existing unattributed pre-review approvals are preserved as historical rows but blocked pending governed proof.
-- Attributed approval rows must prove the exact approval receipt and live authority on every draft/PDF access.
create function institutional_contracts.quote_review_currently_authorized(q institutional_contracts.quotes) returns boolean
language sql stable set search_path=pg_catalog,institutional_contracts set timezone='UTC' as $$
 select q.draft_author is not null and exists(
  select 1 from institutional_contracts.quote_review_requests r join institutional_contracts.quote_review_decisions d on d.request_id=r.id
  join institutional_contracts.quote_authorities a on a.id=d.authority_id
  join institutional_contracts.quote_reviewers rr on rr.user_id=d.reviewer_id
  join institutional_contracts.operators ro on ro.user_id=d.reviewer_id
  join public.profiles rp on rp.id=d.reviewer_id
  join institutional_contracts.quote_authority_verifiers av on av.user_id=a.verifier_id
  join public.profiles ap on ap.id=a.verifier_id
  where r.quote_id=q.quote_id and r.quote_version=q.quote_version and r.requested_by=q.draft_author
   and a.quote_id=r.quote_id and a.quote_version=r.quote_version and a.draft_digest=r.draft_digest
   and r.draft_digest=institutional_contracts.quote_fingerprint(r.draft_snapshot)
   and d.decision='approved_for_draft' and d.approved_digest=institutional_contracts.quote_fingerprint(q.snapshot)
   and d.authority_digest=institutional_contracts.quote_fingerprint(to_jsonb(a))
   and d.reviewer_id<>q.draft_author and a.verifier_id<>q.draft_author and a.verifier_id<>d.reviewer_id
   and rp.is_active and rp.role::text in ('admin','founder') and ap.is_active and ap.role::text in ('admin','founder')
   and a.verified_at<=statement_timestamp() and a.expires_at>statement_timestamp()
   and not exists(select 1 from institutional_contracts.quote_authority_revocations x where x.authority_id=a.id)
 )
$$;
revoke all on function institutional_contracts.quote_review_currently_authorized(institutional_contracts.quotes) from public,anon,authenticated;

create or replace function public.institutional_contract_draft_command(capability text,op text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,institutional_contracts as $$
declare
 u uuid:=auth.uid(); q institutional_contracts.quotes; t institutional_contracts.templates; d institutional_contracts.drafts; qid text; rev integer;
begin
 if not exists(select 1 from institutional_contracts.gate where key_hash=sha256(convert_to(capability,'UTF8'))) then raise insufficient_privilege; end if;
 if not exists(select 1 from institutional_contracts.operators o join public.profiles a on a.id=o.user_id
 where o.user_id=u and a.is_active is true and a.role::text in ('admin','founder')) then raise insufficient_privilege; end if;
 if op='quote' then qid:=p->>'quote_id'; rev:=(p->>'quote_version')::integer;
 elsif op='prepare' then qid:=p->'quote'->>'quote_id'; rev:=(p->'quote'->>'quote_version')::integer;
 else raise insufficient_privilege; end if;
 select * into q from institutional_contracts.quotes where quote_id=qid and quote_version=rev and approved and current_revision for share;
 if not found or not institutional_contracts.quote_review_currently_authorized(q) or q.snapshot->>'status' is distinct from 'approved' or q.snapshot->'current' is distinct from 'true'::jsonb
 or q.snapshot->'provider_signer'->'verified' is distinct from 'true'::jsonb or q.snapshot->'signer'->'verified' is distinct from 'true'::jsonb or q.snapshot->'payer'->'verified' is distinct from 'true'::jsonb then raise insufficient_privilege; end if;
 select * into t from institutional_contracts.templates where version=q.snapshot->>'template_version' and digest=q.snapshot->>'template_digest' for share;
 if not found then raise insufficient_privilege; end if;
 if op='quote' then return jsonb_build_object('quote',q.snapshot,'template',jsonb_build_object('version',t.version,'text',t.body,'digest',t.digest,'state',t.state)); end if;
 if q.snapshot is distinct from p->'quote' or p->>'template_version' is distinct from t.version or p->>'template_digest' is distinct from t.digest
 or length(p->>'document') not between 100 and 200000 or
 encode(sha256(convert_to(p->>'document','UTF8')),'hex') is distinct from p->>'digest' then raise insufficient_privilege; end if;
 insert into institutional_contracts.drafts(quote_id,quote_version,snapshot,document,digest,template_version,template_digest,created_by)
 values(qid,rev,q.snapshot,p->>'document',p->>'digest',t.version,t.digest,u) on conflict(quote_id,quote_version) do nothing;
 select * into d from institutional_contracts.drafts where quote_id=qid and quote_version=rev;
 if d.digest is distinct from p->>'digest' or d.snapshot is distinct from q.snapshot or d.template_digest is distinct from t.digest then raise insufficient_privilege; end if;
 return jsonb_build_object('id',d.id,'digest',d.digest,'state',d.state);
end $$;

create or replace function public.institutional_contract_pdf_command(capability text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,institutional_contracts as $$
declare u uuid:=auth.uid(); q institutional_contracts.quotes; t institutional_contracts.templates; d institutional_contracts.drafts;
begin
 if not exists(select 1 from institutional_contracts.gate where key_hash=sha256(convert_to(capability,'UTF8'))) then raise insufficient_privilege; end if;
 if not exists(select 1 from institutional_contracts.operators o join public.profiles a on a.id=o.user_id
 where o.user_id=u and a.is_active is true and a.role::text in ('admin','founder')) then raise insufficient_privilege; end if;
 select * into q from institutional_contracts.quotes where quote_id=p->>'quoteId' and quote_version=(p->>'quoteVersion')::integer and approved and current_revision for share;
 if not found or not institutional_contracts.quote_review_currently_authorized(q) or q.snapshot->>'status' is distinct from 'approved' or q.snapshot->'current' is distinct from 'true'::jsonb
 or q.snapshot->'provider_signer'->'verified' is distinct from 'true'::jsonb or q.snapshot->'signer'->'verified' is distinct from 'true'::jsonb or q.snapshot->'payer'->'verified' is distinct from 'true'::jsonb then raise insufficient_privilege; end if;
 select * into t from institutional_contracts.templates where version=q.snapshot->>'template_version' and digest=q.snapshot->>'template_digest' and state='attorney_review' for share;
 if not found then raise insufficient_privilege; end if;
 select * into d from institutional_contracts.drafts where id=(p->>'draftId')::uuid and quote_id=q.quote_id and quote_version=q.quote_version and state='draft_only' and digest=p->>'digest' for share;
 if not found or d.snapshot is distinct from q.snapshot or d.template_version is distinct from t.version or d.template_digest is distinct from t.digest
 or encode(sha256(convert_to(d.document,'UTF8')),'hex') is distinct from d.digest then raise insufficient_privilege; end if;
 return jsonb_build_object('id',d.id,'quoteId',d.quote_id,'quoteVersion',d.quote_version,'document',d.document,'digest',d.digest,'templateDigest',d.template_digest,'state',d.state);
end $$;
