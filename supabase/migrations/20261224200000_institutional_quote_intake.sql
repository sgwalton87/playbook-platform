-- Draft intake only. No approval, signer verification, current approved revision change or external actions.
create function public.institutional_quote_intake_command(capability text,op text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,institutional_contracts as $$
declare
 u uuid:=auth.uid(); q institutional_contracts.quotes; t institutional_contracts.templates;
 qid text:=p->>'quote_id'; d jsonb; payload jsonb; snapshot jsonb; expected integer;
 l bigint; i bigint; s bigint; c bigint; x bigint; total bigint; k text; actual integer:=0;
begin
 if not exists(select 1 from institutional_contracts.gate where key_hash=sha256(convert_to(capability,'UTF8'))) then raise insufficient_privilege; end if;
 if not exists(select 1 from institutional_contracts.operators o join public.profiles a on a.id=o.user_id
 where o.user_id=u and a.is_active is true and a.role::text in ('admin','founder')) then raise insufficient_privilege; end if;
 if qid is null or qid !~ '^[a-zA-Z0-9_-]{1,64}$' then raise insufficient_privilege; end if;
 -- Serialize only this quote ID; no cross-quote revision interference.
 perform pg_advisory_xact_lock(hashtextextended(qid,0));
 select * into q from institutional_contracts.quotes where quote_id=qid order by quote_version desc limit 1;
 if found then actual:=q.quote_version; end if;
 if op='load' then
  if actual=0 then return jsonb_build_object('quoteId',qid,'quoteVersion',0,'status','not_started'); end if;
  if q.approved or q.current_revision or q.snapshot->>'status' is distinct from 'draft' then raise insufficient_privilege; end if;
  return jsonb_build_object('quoteId',qid,'quoteVersion',actual,'status','draft','draft',q.snapshot->'intake','templateDigest',q.snapshot->>'template_digest','totalCents',(q.snapshot->>'total_cents')::bigint);
 end if;
 if op is distinct from 'save' or jsonb_typeof(p->'expected_version') is distinct from 'number' or p->>'expected_version' !~ '^[0-9]+$' or (p->>'expected_version')::numeric>2147483646 then raise insufficient_privilege; end if;
 expected:=(p->>'expected_version')::integer;
 if expected is distinct from actual or actual>=2147483647 then raise insufficient_privilege; end if;
 -- Approved/current revisions may not be forked or superseded by a draft form.
 if actual>0 and (q.approved or q.current_revision or q.snapshot->>'status' is distinct from 'draft') then raise insufficient_privilege; end if;
 d:=p->'draft';
 if jsonb_typeof(d) is distinct from 'object' or (select count(*) from jsonb_object_keys(d))<>18 then raise insufficient_privilege; end if;
 foreach k in array array['templateVersion','customer','customerSignerName','customerSignerTitle','customerSignerEmail','customerSignerReviewRef','providerSignerName','providerSignerTitle','providerSignerReviewRef','payerLegalName','payerContact','payerReviewRef','currency'] loop
  if jsonb_typeof(d->k) is distinct from 'string' or length(d->>k) not between 1 and 200 or trim(d->>k) is distinct from d->>k or d->>k ~ '[[:cntrl:]{}]' then raise insufficient_privilege; end if;
 end loop;
 if d->>'currency' is distinct from 'USD' or lower(d->>'customerSignerEmail')=lower(d->>'payerContact')
 or d->>'customerSignerEmail' !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$'
 or d->>'payerContact' !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' then raise insufficient_privilege; end if;
 foreach k in array array['licenseCents','implementationCents','servicesCents','discountCents','taxCents'] loop
  if jsonb_typeof(d->k) is distinct from 'number' or d->>k !~ '^[0-9]+$' or (d->>k)::numeric not between 0 and 10000000000 then raise insufficient_privilege; end if;
 end loop;
 l:=(d->>'licenseCents')::bigint;i:=(d->>'implementationCents')::bigint;s:=(d->>'servicesCents')::bigint;
 c:=(d->>'discountCents')::bigint;x:=(d->>'taxCents')::bigint;total:=l+i+s-c+x;
 if c>l+i+s or total not between 1 and 10000000000 then raise insufficient_privilege; end if;
 select * into t from institutional_contracts.templates where version=d->>'templateVersion' for share;
 if not found then raise insufficient_privilege; end if;
 -- Explicitly non-executable. Never infer verification from a manual reference.
 snapshot:=jsonb_build_object('quote_id',qid,'quote_version',actual+1,'status','draft','current',false,
  'template_version',t.version,'template_digest',t.digest,'currency','USD','customer_legal_name',d->>'customer',
  'signer',jsonb_build_object('entity',d->>'customer','name',d->>'customerSignerName','title',d->>'customerSignerTitle','email',d->>'customerSignerEmail','review_ref',d->>'customerSignerReviewRef','verified',false),
  'provider_signer',jsonb_build_object('name',d->>'providerSignerName','title',d->>'providerSignerTitle','review_ref',d->>'providerSignerReviewRef','verified',false),
  'payer',jsonb_build_object('legal_name',d->>'payerLegalName','contact',d->>'payerContact','review_ref',d->>'payerReviewRef','verified',false),
  'license_cents',l,'implementation_cents',i,'services_cents',s,'discount_cents',c,'tax_cents',x,'total_cents',total,'intake',d);
 insert into institutional_contracts.quotes(quote_id,quote_version,snapshot,approved,current_revision) values(qid,actual+1,snapshot,false,false);
 return jsonb_build_object('quoteId',qid,'quoteVersion',actual+1,'status','draft','draft',d,'templateDigest',t.digest,'totalCents',total);
end $$;
revoke all on function public.institutional_quote_intake_command(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.institutional_quote_intake_command(text,text,jsonb) to authenticated;
