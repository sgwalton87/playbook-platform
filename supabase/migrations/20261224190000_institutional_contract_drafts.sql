-- Draft only; no seeded operators, approved quotes, credentials, sends or payment path.
create schema institutional_contracts;
revoke all on schema institutional_contracts from public,anon,authenticated;
create table institutional_contracts.gate(singleton boolean primary key default true check(singleton), key_hash bytea not null check(octet_length(key_hash)=32));
create table institutional_contracts.operators(user_id uuid primary key references public.profiles(id));
create table institutional_contracts.templates(
 version text primary key, body text not null check(length(body) between 101 and 100000),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 state text not null default 'attorney_review' check(state='attorney_review'),
 check(encode(sha256(convert_to(body,'UTF8')),'hex')=digest)
);
-- A changed template must use a new version. No public/client write grants.
create function institutional_contracts.refuse_template_mutation() returns trigger
language plpgsql set search_path=pg_catalog as $$begin raise insufficient_privilege; end$$;
create trigger immutable_template before update or delete on institutional_contracts.templates
for each row execute function institutional_contracts.refuse_template_mutation();
create table institutional_contracts.quotes(
 quote_id text not null, quote_version integer not null check(quote_version>0), snapshot jsonb not null,
 approved boolean not null default false, current_revision boolean not null default false,
 primary key(quote_id,quote_version),
 check(snapshot->>'quote_id'=quote_id and (snapshot->>'quote_version')::integer=quote_version)
);
create unique index institutional_current_quote on institutional_contracts.quotes(quote_id) where current_revision;
create table institutional_contracts.drafts(
 id uuid primary key default gen_random_uuid(), quote_id text not null, quote_version integer not null,
 snapshot jsonb not null, document text not null, digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 template_version text not null references institutional_contracts.templates(version), template_digest text not null, created_by uuid not null, created_at timestamptz not null default now(),
 state text not null default 'draft_only' check(state='draft_only'),
 unique(quote_id,quote_version), foreign key(quote_id,quote_version) references institutional_contracts.quotes
);
alter table institutional_contracts.templates enable row level security;
alter table institutional_contracts.gate enable row level security;
alter table institutional_contracts.operators enable row level security;
alter table institutional_contracts.quotes enable row level security;
alter table institutional_contracts.drafts enable row level security;
revoke all on all tables in schema institutional_contracts from public,anon,authenticated;
create function public.institutional_contract_draft_command(capability text,op text,p jsonb) returns jsonb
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
 if not found or q.snapshot->>'status' is distinct from 'approved' or q.snapshot->'current' is distinct from 'true'::jsonb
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
revoke all on function public.institutional_contract_draft_command(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.institutional_contract_draft_command(text,text,jsonb) to authenticated;
