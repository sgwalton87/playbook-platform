-- Draft additive schema; apply only to an isolated approved PBOS database first.
-- All routes use server-only service role after authorization; no anon/authenticated reads/writes.
create table public.pb_book_requests (
 id uuid primary key, owner_id uuid references auth.users(id) on delete set null,
 kind text not null check(kind in ('contributor','institution','referral','sponsor','updates')),
 email text not null check(length(email) between 3 and 254), name text not null check(length(name) between 1 and 100),
 role text not null default '', edition text not null default '', organization text not null default '', organization_kind text not null default '',
 updates boolean not null default false, consent_version text not null, dedupe_key text unique not null check(length(dedupe_key)=64), recipient_key text not null check(length(recipient_key)=64),
 status text not null default 'received' check(status in ('received','in_review','changes_requested','editorial_reviewed','permissions_pending','withdrawn','closed')),
 contact_ref text not null default '' check(length(contact_ref)<=160), staff_note text not null default '' check(length(staff_note)<=1000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index pb_book_requests_recipient_time on public.pb_book_requests(recipient_key,created_at);
create index pb_book_requests_time on public.pb_book_requests(created_at desc);
create table public.pb_book_revisions (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 edition text not null check(edition in ('Volume I','Future volume','Either')), title text not null check(length(title) between 1 and 160), name text not null check(length(name) between 1 and 100),
 letter text not null check(length(letter) between 1 and 20000), bio text not null default '' check(length(bio)<=1500), photo_notes text not null default '' check(length(photo_notes)<=2500), photo_review boolean not null default false check(photo_notes='' or photo_review),
 content_hash text not null check(length(content_hash)=64), terms_version text not null,
 status text not null default 'received' check(status in ('received','in_review','changes_requested','editorial_reviewed','permissions_pending','withdrawn','closed')),
 author_decision text check(author_decision in ('approve-text','request-changes','withdraw')), staff_note text not null default '' check(length(staff_note)<=1000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(owner_id,content_hash)
);
create index pb_book_revisions_owner on public.pb_book_revisions(owner_id,created_at desc);
create table public.pb_book_correspondence_audit (
 id uuid primary key default gen_random_uuid(), entity_type text not null check(entity_type in ('request','revision')),
 entity_id uuid not null, actor_id uuid references auth.users(id) on delete set null,
 action text not null, previous_status text, next_status text, content_hash text, terms_version text,
 created_at timestamptz not null default now()
);
alter table public.pb_book_requests enable row level security;
alter table public.pb_book_revisions enable row level security;
alter table public.pb_book_correspondence_audit enable row level security;
revoke all on public.pb_book_requests,public.pb_book_revisions,public.pb_book_correspondence_audit from public,anon,authenticated;
grant select,insert,update,delete on public.pb_book_requests,public.pb_book_revisions,public.pb_book_correspondence_audit to service_role;
-- One serialized operation makes per-recipient and global intake limits atomic.
-- Duplicate acknowledgement returns no prior ID, contact data, or owner binding.
create function public.pb_book_receive(p jsonb) returns text language plpgsql security invoker set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(847291104);
 if exists(select 1 from public.pb_book_requests where dedupe_key=p->>'dedupe_key') then return 'received'; end if;
 if (select count(*) from public.pb_book_requests where created_at>now()-interval '1 day')>=1000 or
 (select count(*) from public.pb_book_requests where recipient_key=p->>'recipient_key' and created_at>now()-interval '1 day')>=10 then return 'limited'; end if;
 insert into public.pb_book_requests(id,owner_id,kind,email,name,role,edition,organization,organization_kind,updates,consent_version,dedupe_key,recipient_key)
 values((p->>'id')::uuid,nullif(p->>'owner_id','')::uuid,p->>'kind',p->>'email',p->>'name',p->>'role',p->>'edition',p->>'organization',p->>'organization_kind',(p->>'updates')::boolean,p->>'consent_version',p->>'dedupe_key',p->>'recipient_key');
 insert into public.pb_book_correspondence_audit(entity_type,entity_id,actor_id,action,next_status,terms_version) values('request',(p->>'id')::uuid,nullif(p->>'owner_id','')::uuid,'received','received',p->>'consent_version');
 return 'received';
end $$;
-- Re-check authority in the transaction. No UI flag or mailbox grants authority.
create function public.pb_book_staff_review(p_type text,p_id uuid,p_actor uuid,p_expected text,p_next text,p_note text,p_contact text) returns boolean language plpgsql security invoker set search_path='' as $$
declare changed uuid;
begin
 if not exists(select 1 from public.profiles where id=p_actor and is_active=true and (role in ('founder','admin') or is_admin=true)) then raise exception 'Denied' using errcode='42501'; end if;
 if not ((p_expected='received' and p_next in ('in_review','closed')) or (p_expected='in_review' and p_next in ('changes_requested','editorial_reviewed','permissions_pending','closed')) or (p_expected='changes_requested' and p_next in ('in_review','closed')) or (p_expected='editorial_reviewed' and p_next in ('changes_requested','permissions_pending','closed')) or (p_expected='permissions_pending' and p_next in ('changes_requested','closed'))) then return false; end if;
 if p_type='request' then update public.pb_book_requests set status=p_next,staff_note=p_note,contact_ref=p_contact,updated_at=now() where id=p_id and status=p_expected returning id into changed;
 elsif p_type='revision' then update public.pb_book_revisions set status=p_next,staff_note=p_note,updated_at=now() where id=p_id and status=p_expected returning id into changed;
 else return false; end if;
 if changed is null then return false; end if;
 insert into public.pb_book_correspondence_audit(entity_type,entity_id,actor_id,action,previous_status,next_status) values(p_type,p_id,p_actor,'staff_review',p_expected,p_next);
 return true;
end $$;
create function public.pb_book_author_decision(p_id uuid,p_owner uuid,p_hash text,p_action text,p_version text) returns boolean language plpgsql security invoker set search_path='' as $$
declare old_status text; next_status text;
begin
 select status into old_status from public.pb_book_revisions where id=p_id and owner_id=p_owner and content_hash=p_hash for update;
 if not found or old_status in ('withdrawn','closed') then return false; end if;
 if p_action='approve-text' and old_status in ('editorial_reviewed','permissions_pending') then next_status='permissions_pending';
 elsif p_action='request-changes' then next_status='changes_requested';
 elsif p_action='withdraw' then next_status='withdrawn';
 else return false; end if;
 update public.pb_book_revisions set author_decision=p_action,status=next_status,updated_at=now() where id=p_id;
 insert into public.pb_book_correspondence_audit(entity_type,entity_id,actor_id,action,previous_status,next_status,content_hash,terms_version) values('revision',p_id,p_owner,p_action,old_status,next_status,p_hash,p_version);
 return true;
end $$;
revoke all on function public.pb_book_receive(jsonb),public.pb_book_staff_review(text,uuid,uuid,text,text,text,text),public.pb_book_author_decision(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.pb_book_receive(jsonb),public.pb_book_staff_review(text,uuid,uuid,text,text,text,text),public.pb_book_author_decision(uuid,uuid,text,text,text) to service_role;
-- Versioned, immutable permission requests; scope-specific decisions, never automatic publication.
-- Staff supplies the separately approved agreement and review reference; no legal terms are invented here.
create table public.pb_book_permission_requests (
 id uuid primary key default gen_random_uuid(), revision_id uuid not null references public.pb_book_revisions(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade, requested_by uuid references auth.users(id) on delete set null,
 scope text not null check(scope in ('text-publication','photo-publication','future-reuse','marketing')),
 terms_version text not null check(length(terms_version) between 1 and 100), terms_text text not null check(length(terms_text) between 1 and 12000),
 terms_hash text not null check(length(terms_hash)=64), asset_reference text not null default '' check(length(asset_reference)<=500),
 review_reference text not null check(length(review_reference) between 1 and 200),
 decision text not null default 'pending' check(decision in ('pending','accept','decline','withdraw-request')),
 created_at timestamptz not null default now(), decided_at timestamptz,
 unique(revision_id,scope,terms_hash),check(scope<>'photo-publication' or length(asset_reference)>0)
);
create index pb_book_permissions_owner_idx on public.pb_book_permission_requests(owner_id,created_at desc);
alter table public.pb_book_permission_requests enable row level security;
revoke all on public.pb_book_permission_requests from public,anon,authenticated;
grant select,insert,update,delete on public.pb_book_permission_requests to service_role;
create function public.pb_book_request_permission(p_revision uuid,p_actor uuid,p jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
declare author uuid; new_id uuid;
begin
 if not exists(select 1 from public.profiles where id=p_actor and is_active=true and (role in ('founder','admin') or is_admin=true)) then raise exception 'Denied' using errcode='42501'; end if;
 select owner_id into author from public.pb_book_revisions where id=p_revision and status='permissions_pending' and author_decision='approve-text' for update;
 if not found then return false; end if;
 insert into public.pb_book_permission_requests(revision_id,owner_id,requested_by,scope,terms_version,terms_text,terms_hash,asset_reference,review_reference)
 values(p_revision,author,p_actor,p->>'scope',p->>'terms_version',p->>'terms_text',p->>'terms_hash',p->>'asset_reference',p->>'review_reference')
 on conflict(revision_id,scope,terms_hash) do nothing returning id into new_id;
 if new_id is not null then insert into public.pb_book_correspondence_audit(entity_type,entity_id,actor_id,action,content_hash,terms_version) values('revision',p_revision,p_actor,'permission_requested:'||(p->>'scope'),p->>'terms_hash',p->>'terms_version'); end if;
 return true;
end $$;
create function public.pb_book_decide_permission(p_id uuid,p_owner uuid,p_hash text,p_decision text) returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.pb_book_permission_requests%rowtype;
begin
 select * into r from public.pb_book_permission_requests where id=p_id and owner_id=p_owner and terms_hash=p_hash for update;
 if not found then return false; end if;
 if not ((r.decision='pending' and p_decision in ('accept','decline')) or (r.decision='accept' and p_decision='withdraw-request')) then return false; end if;
 if p_decision<>'withdraw-request' and not exists(select 1 from public.pb_book_revisions where id=r.revision_id and owner_id=p_owner and status='permissions_pending' and author_decision='approve-text') then return false; end if;
 update public.pb_book_permission_requests set decision=p_decision,decided_at=now() where id=p_id;
 insert into public.pb_book_correspondence_audit(entity_type,entity_id,actor_id,action,content_hash,terms_version) values('revision',r.revision_id,p_owner,'permission_decision:'||r.scope||':'||p_decision,r.terms_hash,r.terms_version);
 return true;
end $$;
revoke all on function public.pb_book_request_permission(uuid,uuid,jsonb),public.pb_book_decide_permission(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.pb_book_request_permission(uuid,uuid,jsonb),public.pb_book_decide_permission(uuid,uuid,text,text) to service_role;
