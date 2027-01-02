-- Add the verified-account workflow to the existing book correspondence records.
-- Private definer is not an exposed Data API schema. Public wrapper is invoker-only.
-- Existing scholar, authentication, recommendation and contact tables are unchanged.
create schema pb_book_private;
revoke all on schema pb_book_private from public,anon,authenticated;
grant usage on schema pb_book_private to authenticated;
create table pb_book_private.settings (
  singleton boolean primary key default true check(singleton),
  intake_open boolean not null default false
);
insert into pb_book_private.settings(singleton,intake_open) values(true,false);
alter table pb_book_private.settings enable row level security;
revoke all on pb_book_private.settings from public,anon,authenticated;
alter table public.pb_book_requests
 add column referral_name text not null default '' check(length(referral_name)<=100),
 add column referral_role text not null default '' check(length(referral_role)<=100),
 add column inquiry_note text not null default '' check(length(inquiry_note)<=1000),
 add column referral_permission boolean not null default false;
alter table public.pb_book_requests add constraint pb_book_referral_account_fields
 check(referral_name='' or (kind='referral' and referral_permission));
create index pb_book_requests_owner_idx on public.pb_book_requests(owner_id,created_at desc);

create function pb_book_private.field(p jsonb,k text,n int,required boolean default false,multiline boolean default false)
returns text language plpgsql immutable security invoker set search_path='' as $$
declare s text;
begin
 if not (p ? k) then s:=''; elsif jsonb_typeof(p->k)='string' then s:=p->>k;
 else raise exception 'Invalid form field' using errcode='22023'; end if;
 if length(s)>n or (required and btrim(s)='') or
    (case when multiline then translate(s,E'\n\r\t','') else s end) ~ '[[:cntrl:]]'
 then raise exception 'Invalid form field' using errcode='22023';end if;
 return btrim(s);
end $$;
revoke all on function pb_book_private.field(jsonb,text,int,boolean,boolean) from public,anon,authenticated;
create function pb_book_private.fingerprint(p jsonb) returns text language sql immutable security invoker set search_path='' as $$
 select encode(sha256(convert_to(p::text,'UTF8')),'hex')
$$;
revoke all on function pb_book_private.fingerprint(jsonb) from public,anon,authenticated;

create function pb_book_private.command(op text,p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id'; actor_email text; staff boolean;
 v text:='PB-WEB-ACCOUNT-1.0'; k text; n text; r text:=''; ed text:=''; org text:=''; orgkind text:='';
 referral text:=''; refrole text:=''; note text:=''; refconsent boolean:=false;
 rid uuid; recipient text; dedupe text; answer text; saved uuid; h text;
 title text; letter text; bio text; photo text; photoreview boolean; action text;
 scope text; termsver text; termstext text; assetref text; reviewref text; p_hash text;
 typ text; expected text; nextstate text; contact text; result jsonb; page_cursor uuid;
 allowed_roles text[]:=array['professional athlete','international athlete','college athlete','coach','scout','mentor','school administrator','educator','counselor','community partner','parent / guardian','other'];
begin
 -- Bind every operation to the signed provider identity and a current session.
 if actor is null or sid is null or not exists(
   select 1 from auth.sessions s where s.id::text=sid and s.user_id=actor and (s.not_after is null or s.not_after>now())
 ) then raise exception 'Sign in again' using errcode='42501';end if;
 select lower(btrim(u.email)) into actor_email from auth.users u
 where u.id=actor and u.email_confirmed_at is not null and u.deleted_at is null
 and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now());
 if actor_email is null or length(actor_email) not between 3 and 254 then raise exception 'Verified account required' using errcode='42501';end if;
 if not exists(select 1 from public.profiles where id=actor and is_active=true) then raise exception 'Active account required' using errcode='42501';end if;
 staff:=exists(select 1 from public.profiles where id=actor and is_active=true and (role in ('founder','admin') or is_admin=true));
 if jsonb_typeof(p) is distinct from 'object' or pg_column_size(p)>100000 then raise exception 'Invalid request' using errcode='22023';end if;
 if op='status' then return jsonb_build_object('open',(select intake_open from pb_book_private.settings where singleton),'staff',staff);end if;
 if not exists(select 1 from pb_book_private.settings where singleton and intake_open) then raise exception 'Correspondence intake is closed' using errcode='42501';end if;

 if op in ('my_requests','my_revisions','my_permissions','staff_requests','staff_revisions','staff_permissions') then
  page_cursor:=nullif(pb_book_private.field(p,'before',36),'')::uuid;
 end if;
 if op='my_requests' then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb) into result from (
    select x.id,x.kind,x.name,x.organization,x.organization_kind,x.role,x.edition,x.referral_name,x.referral_role,x.inquiry_note,x.status,x.created_at,x.updated_at
    from public.pb_book_requests x where x.owner_id=actor and (page_cursor is null or (x.created_at,x.id)<(select y.created_at,y.id from public.pb_book_requests y where y.id=page_cursor and y.owner_id=actor)) order by x.created_at desc,x.id desc limit 101
  ) q;return result;
 elsif op='my_revisions' then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb) into result from (
    select x.id,x.edition,x.title,x.name,x.letter,x.bio,x.photo_notes,x.photo_review,x.content_hash,x.terms_version,x.status,x.author_decision,x.staff_note,x.created_at
    from public.pb_book_revisions x where x.owner_id=actor and (page_cursor is null or (x.created_at,x.id)<(select y.created_at,y.id from public.pb_book_revisions y where y.id=page_cursor and y.owner_id=actor)) order by x.created_at desc,x.id desc limit 101
  ) q;return result;
 elsif op='my_permissions' then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb) into result from (
    select x.id,x.revision_id,x.scope,x.terms_version,x.terms_text,x.terms_hash,x.asset_reference,x.review_reference,x.decision,x.created_at,x.decided_at
    from public.pb_book_permission_requests x where x.owner_id=actor and (page_cursor is null or (x.created_at,x.id)<(select y.created_at,y.id from public.pb_book_permission_requests y where y.id=page_cursor and y.owner_id=actor)) order by x.created_at desc,x.id desc limit 101
  ) q;return result;
 elsif op='receive' then
  if p->>'adult' is distinct from 'yes' or p->>'requested' is distinct from 'yes' or coalesce(p->>'website','')<>'' then
    raise exception 'Adult and request confirmations required' using errcode='22023';end if;
  k:=pb_book_private.field(p,'kind',20,true);n:=pb_book_private.field(p,'name',100,true);
  if k not in ('contributor','institution','referral') then raise exception 'Unsupported request' using errcode='22023';end if;
  if k='contributor' then
   r:=pb_book_private.field(p,'role',100,true);ed:=pb_book_private.field(p,'edition',30,true);
   if not (r=any(allowed_roles)) or ed not in ('Volume I','Future volume','Either') then raise exception 'Invalid contributor fields' using errcode='22023';end if;
  elsif k='institution' then
   r:=pb_book_private.field(p,'role',100,true);org:=pb_book_private.field(p,'organization',150,true);
   orgkind:=pb_book_private.field(p,'organizationKind',40,true);note:=pb_book_private.field(p,'note',1000,false,true);
   if not (r=any(allowed_roles)) or orgkind not in ('School','District','Athletic team','AAU program','College','Community organization','Other') then raise exception 'Invalid institution fields' using errcode='22023';end if;
  else
   referral:=pb_book_private.field(p,'referralName',100,true);refrole:=pb_book_private.field(p,'referralRole',100,true);
   note:=pb_book_private.field(p,'note',1000,false,true);refconsent:=coalesce(p->>'referralPermission'='yes',false);
   if not refconsent then raise exception 'Referral permission required' using errcode='22023';end if;
   -- Names and professional context only; no direct third-party email or phone collection.
   if (referral||refrole||note) ~ '[@]|[0-9]{7,}' then raise exception 'Do not provide private contact details' using errcode='22023';end if;
  end if;
  recipient:=pb_book_private.fingerprint(jsonb_build_array('book-account',actor));
  dedupe:=pb_book_private.fingerprint(jsonb_build_array(v,actor,k,n,r,ed,org,orgkind,referral,refrole,note));
  rid:=gen_random_uuid();
  answer:=public.pb_book_receive(jsonb_build_object('id',rid,'owner_id',actor,'kind',k,'email',actor_email,'name',n,'role',r,'edition',ed,'organization',org,'organization_kind',orgkind,'updates',false,'consent_version',v,'dedupe_key',dedupe,'recipient_key',recipient));
  if answer<>'received' then raise exception 'Request limit reached' using errcode='22023';end if;
  update public.pb_book_requests set referral_name=referral,referral_role=refrole,inquiry_note=note,referral_permission=refconsent where id=rid and owner_id=actor;
  select id into saved from public.pb_book_requests where dedupe_key=dedupe and owner_id=actor;
  if saved is null then raise exception 'Unable to confirm request' using errcode='42501';end if;
  return jsonb_build_object('id',saved,'status','received','kind',k);
 elsif op='submit' then
  if p->>'adult' is distinct from 'yes' or p->>'author' is distinct from 'yes' then raise exception 'Adult and authorship confirmations required' using errcode='22023';end if;
  ed:=pb_book_private.field(p,'edition',30,true);if ed not in ('Volume I','Future volume','Either') then raise exception 'Invalid edition' using errcode='22023';end if;
  title:=pb_book_private.field(p,'title',160,true);n:=pb_book_private.field(p,'name',100,true);
  letter:=pb_book_private.field(p,'letter',20000,true,true);bio:=pb_book_private.field(p,'bio',1500,false,true);
  photo:=pb_book_private.field(p,'photoNotes',2500,false,true);photoreview:=coalesce(p->>'photoReview'='yes',false);
  if photo<>'' and not photoreview then raise exception 'Private review consent required' using errcode='22023';end if;
  h:=pb_book_private.fingerprint(jsonb_build_array(ed,title,n,letter,bio,photo,photoreview));
  perform pg_advisory_xact_lock(hashtextextended('pb-book-revision:'||actor::text,0));
  select id into saved from public.pb_book_revisions where owner_id=actor and content_hash=h;
  if saved is not null then return jsonb_build_object('id',saved,'status','recorded');end if;
  if (select count(*) from public.pb_book_revisions where owner_id=actor and created_at>now()-interval '1 day')>=10 then raise exception 'Revision limit reached' using errcode='22023';end if;
  insert into public.pb_book_revisions(owner_id,edition,title,name,letter,bio,photo_notes,photo_review,content_hash,terms_version)
  values(actor,ed,title,n,letter,bio,photo,photoreview,h,v) returning id into saved;
  insert into public.pb_book_correspondence_audit(entity_type,entity_id,actor_id,action,next_status,content_hash,terms_version)
  values('revision',saved,actor,'submitted','received',h,v);
  return jsonb_build_object('id',saved,'status','recorded');
 elsif op='author_decision' then
  if p->>'decisionConfirmed' is distinct from 'yes' then raise exception 'Exact revision confirmation required' using errcode='22023';end if;
  rid:=pb_book_private.field(p,'revisionId',36,true)::uuid;h:=pb_book_private.field(p,'hash',64,true);action:=pb_book_private.field(p,'action',30,true);
  if h!~'^[a-f0-9]{64}$' or action not in ('approve-text','request-changes','withdraw') then raise exception 'Invalid decision' using errcode='22023';end if;
  perform 1 from public.pb_book_revisions x where x.id=rid and x.owner_id=actor and x.content_hash=h and x.terms_version=v
    and x.author_decision is distinct from action and (action<>'approve-text' or x.status='editorial_reviewed') for update;
  if not found or not public.pb_book_author_decision(rid,actor,h,action,v) then raise exception 'Decision unavailable' using errcode='42501';end if;
  return 'true'::jsonb;
 elsif op='permission_decision' then
  if p->>'termsConfirmed' is distinct from 'yes' then raise exception 'Exact terms confirmation required' using errcode='22023';end if;
  rid:=pb_book_private.field(p,'permissionId',36,true)::uuid;h:=pb_book_private.field(p,'termsHash',64,true);action:=pb_book_private.field(p,'decision',30,true);
  if h!~'^[a-f0-9]{64}$' or action not in ('accept','decline','withdraw-request') then raise exception 'Invalid permission decision' using errcode='22023';end if;
  if not public.pb_book_decide_permission(rid,actor,h,action) then raise exception 'Permission decision unavailable' using errcode='42501';end if;
  return 'true'::jsonb;
 end if;
 -- Staff-only operations: a user cannot supply another actor id or claim a staff role.
 if not staff then raise exception 'Staff authority required' using errcode='42501';end if;
 if op='staff_requests' then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb) into result from (
   select x.id,x.kind,x.name,x.email,x.organization,x.organization_kind,x.role,x.edition,x.updates,x.referral_name,x.referral_role,x.inquiry_note,x.referral_permission,x.status,x.staff_note,x.contact_ref,x.created_at
   from public.pb_book_requests x where (page_cursor is null or (x.created_at,x.id)<(select y.created_at,y.id from public.pb_book_requests y where y.id=page_cursor)) order by x.created_at desc,x.id desc limit 101
  ) q;return result;
 elsif op='staff_revisions' then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb) into result from (
   select x.id,x.owner_id,x.edition,x.title,x.name,x.letter,x.bio,x.photo_notes,x.photo_review,x.content_hash,x.terms_version,x.status,x.author_decision,x.staff_note,x.created_at
   from public.pb_book_revisions x where (page_cursor is null or (x.created_at,x.id)<(select y.created_at,y.id from public.pb_book_revisions y where y.id=page_cursor)) order by x.created_at desc,x.id desc limit 101
  ) q;return result;
 elsif op='staff_permissions' then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb) into result from (
   select x.id,x.revision_id,x.scope,x.terms_version,x.terms_text,x.terms_hash,x.asset_reference,x.review_reference,x.decision,x.created_at,x.decided_at
   from public.pb_book_permission_requests x where (page_cursor is null or (x.created_at,x.id)<(select y.created_at,y.id from public.pb_book_permission_requests y where y.id=page_cursor)) order by x.created_at desc,x.id desc limit 101
  ) q;return result;
 elsif op='staff_review' then
  rid:=pb_book_private.field(p,'id',36,true)::uuid;typ:=pb_book_private.field(p,'type',20,true);
  expected:=pb_book_private.field(p,'expectedStatus',30,true);nextstate:=pb_book_private.field(p,'status',30,true);
  note:=pb_book_private.field(p,'note',1000,false,true);contact:=pb_book_private.field(p,'contactRef',160);
  if typ not in ('request','revision') or (typ='revision' and nextstate='permissions_pending') then raise exception 'Invalid staff transition' using errcode='22023';end if;
  if not public.pb_book_staff_review(typ,rid,actor,expected,nextstate,note,contact) then raise exception 'Review unavailable' using errcode='42501';end if;
  return 'true'::jsonb;
 elsif op='request_permission' then
  rid:=pb_book_private.field(p,'id',36,true)::uuid;
  if p->>'termsReviewed' is distinct from 'yes' then raise exception 'Review exact terms first' using errcode='22023';end if;
  scope:=pb_book_private.field(p,'scope',30,true);termsver:=pb_book_private.field(p,'termsVersion',100,true);termstext:=pb_book_private.field(p,'termsText',12000,true,true);
  assetref:=pb_book_private.field(p,'assetReference',500);reviewref:=pb_book_private.field(p,'reviewReference',200,true);
  if scope not in ('text-publication','photo-publication','future-reuse','marketing') or (scope='photo-publication' and assetref='') then raise exception 'Invalid permission scope or asset' using errcode='22023';end if;
  p_hash:=pb_book_private.fingerprint(jsonb_build_array(scope,termsver,termstext,assetref,reviewref));
  if not public.pb_book_request_permission(rid,actor,jsonb_build_object('scope',scope,'terms_version',termsver,'terms_text',termstext,'terms_hash',p_hash,'asset_reference',assetref,'review_reference',reviewref)) then raise exception 'Permission request unavailable' using errcode='42501';end if;
  return 'true'::jsonb;
 end if;
 raise exception 'Unsupported action' using errcode='22023';
end $$;
revoke all on function pb_book_private.command(text,jsonb) from public,anon,authenticated;
grant execute on function pb_book_private.command(text,jsonb) to authenticated;
create function public.pb_book_account_command(op text,p jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select pb_book_private.command(op,p)
$$;
revoke all on function public.pb_book_account_command(text,jsonb) from public,anon,authenticated;
grant execute on function public.pb_book_account_command(text,jsonb) to authenticated;
