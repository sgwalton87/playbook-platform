-- Internal read-only draft download. No signature, approval or other mutation.
create function public.institutional_contract_pdf_command(capability text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,institutional_contracts as $$
declare u uuid:=auth.uid(); q institutional_contracts.quotes; t institutional_contracts.templates; d institutional_contracts.drafts;
begin
 if not exists(select 1 from institutional_contracts.gate where key_hash=sha256(convert_to(capability,'UTF8'))) then raise insufficient_privilege; end if;
 if not exists(select 1 from institutional_contracts.operators o join public.profiles a on a.id=o.user_id
 where o.user_id=u and a.is_active is true and a.role::text in ('admin','founder')) then raise insufficient_privilege; end if;
 select * into q from institutional_contracts.quotes where quote_id=p->>'quoteId' and quote_version=(p->>'quoteVersion')::integer and approved and current_revision for share;
 if not found or q.snapshot->>'status' is distinct from 'approved' or q.snapshot->'current' is distinct from 'true'::jsonb
 or q.snapshot->'provider_signer'->'verified' is distinct from 'true'::jsonb or q.snapshot->'signer'->'verified' is distinct from 'true'::jsonb or q.snapshot->'payer'->'verified' is distinct from 'true'::jsonb then raise insufficient_privilege; end if;
 select * into t from institutional_contracts.templates where version=q.snapshot->>'template_version' and digest=q.snapshot->>'template_digest' and state='attorney_review' for share;
 if not found then raise insufficient_privilege; end if;
 select * into d from institutional_contracts.drafts where id=(p->>'draftId')::uuid and quote_id=q.quote_id and quote_version=q.quote_version and state='draft_only' and digest=p->>'digest' for share;
 if not found or d.snapshot is distinct from q.snapshot or d.template_version is distinct from t.version or d.template_digest is distinct from t.digest
 or encode(sha256(convert_to(d.document,'UTF8')),'hex') is distinct from d.digest then raise insufficient_privilege; end if;
 return jsonb_build_object('id',d.id,'quoteId',d.quote_id,'quoteVersion',d.quote_version,'document',d.document,'digest',d.digest,'templateDigest',d.template_digest,'state',d.state);
end $$;
revoke all on function public.institutional_contract_pdf_command(text,jsonb) from public,anon,authenticated;
grant execute on function public.institutional_contract_pdf_command(text,jsonb) to authenticated;
