\set ON_ERROR_STOP on
begin;
-- Disposable database only. All fictional fixtures rolled back.
do $$
declare t text; f text; r text;
begin
 foreach t in array array['pb_book_requests','pb_book_revisions','pb_book_permission_requests','pb_book_correspondence_audit'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t and c.relrowsecurity) then raise exception 'RLS missing: %',t;end if;
  foreach r in array array['anon','authenticated'] loop
   if has_table_privilege(r,'public.'||t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Client privilege leak: % %',r,t;end if;
  end loop;
 end loop;
 foreach f in array array['pb_book_receive(jsonb)','pb_book_staff_review(text,uuid,uuid,text,text,text,text)','pb_book_author_decision(uuid,uuid,text,text,text)','pb_book_request_permission(uuid,uuid,jsonb)','pb_book_decide_permission(uuid,uuid,text,text)'] loop
  foreach r in array array['anon','authenticated'] loop
   if has_function_privilege(r,'public.'||f,'EXECUTE') then raise exception 'Client RPC privilege leak: % %',r,f;end if;
  end loop;
  if not has_function_privilege('service_role','public.'||f,'EXECUTE') then raise exception 'Missing server RPC grant: %',f;end if;
 end loop;
end $$;
insert into auth.users(id,email) values ('00000000-0000-4000-8000-00000000bc01','book-staff@example.invalid'),('00000000-0000-4000-8000-00000000bc02','book-author@example.invalid'),('00000000-0000-4000-8000-00000000bc03','book-other@example.invalid');
insert into public.profiles(id,username,role,is_admin,is_active) values ('00000000-0000-4000-8000-00000000bc01','book-preflight-staff','admin',true,true),('00000000-0000-4000-8000-00000000bc02','book-preflight-author','mentor',false,true),('00000000-0000-4000-8000-00000000bc03','book-preflight-other','mentor',false,true) on conflict(id) do update set role=excluded.role,is_admin=excluded.is_admin,is_active=excluded.is_active;
set local role service_role;
do $$
declare p jsonb; rid uuid:='00000000-0000-4000-8000-00000000bc04'; author uuid:='00000000-0000-4000-8000-00000000bc02'; staff uuid:='00000000-0000-4000-8000-00000000bc01'; other uuid:='00000000-0000-4000-8000-00000000bc03'; permission_id uuid; h text:=repeat('a',64); th text:=repeat('b',64);
begin
 p=jsonb_build_object('id',rid,'owner_id',author,'kind','contributor','email','book-author@example.invalid','name','Fictional','role','coach','edition','Volume I','organization','','organization_kind','','updates',false,'consent_version','TEST','dedupe_key',repeat('c',64),'recipient_key',repeat('d',64));
 if public.pb_book_receive(p)<>'received' then raise exception 'Initial intake failed';end if;
 if public.pb_book_receive(p)<>'received' then raise exception 'Replay acknowledgment failed';end if;
 if (select count(*) from public.pb_book_requests where id=rid)<>1 then raise exception 'Intake count failed';end if;
 if (select count(*) from public.pb_book_correspondence_audit where entity_id=rid and entity_type='request' and action='received')<>1 then raise exception 'Duplicate intake audit row';end if;
 insert into public.pb_book_revisions(id,owner_id,edition,title,name,letter,content_hash,terms_version) values(rid,author,'Volume I','Fictional letter','Fictional','Fictional body',h,'TEST');
 begin perform public.pb_book_staff_review('revision',rid,other,'received','in_review','','');raise exception 'Unauthorized staff review accepted';exception when insufficient_privilege then null;end;
 if public.pb_book_staff_review('revision',rid,staff,'received','editorial_reviewed','','') then raise exception 'Skipped review';end if;
 if not public.pb_book_staff_review('revision',rid,staff,'received','in_review','review','') then raise exception 'Review failed';end if;
 if not public.pb_book_staff_review('revision',rid,staff,'in_review','editorial_reviewed','reviewed','') then raise exception 'Review failed';end if;
 if public.pb_book_author_decision(rid,other,h,'approve-text','TEST') or public.pb_book_author_decision(rid,author,repeat('e',64),'approve-text','TEST') then raise exception 'Cross-author or wrong hash accepted';end if;
 if not public.pb_book_author_decision(rid,author,h,'approve-text','TEST') then raise exception 'Author decision failed';end if;
 p=jsonb_build_object('scope','photo-publication','terms_version','FICTIONAL','terms_text','Fictional terms','terms_hash',th,'asset_reference','fictional photo','review_reference','fictional review');
 if not public.pb_book_request_permission(rid,staff,p) then raise exception 'Permission request failed';end if;select id into permission_id from public.pb_book_permission_requests where revision_id=rid;
 if public.pb_book_decide_permission(permission_id,other,th,'accept') or public.pb_book_decide_permission(permission_id,author,h,'accept') then raise exception 'Wrong owner or terms hash accepted';end if;
 if not public.pb_book_decide_permission(permission_id,author,th,'accept') then raise exception 'Permission decision failed';end if;
 if public.pb_book_decide_permission(permission_id,author,th,'accept') then raise exception 'Replay accepted';end if;
 if not public.pb_book_decide_permission(permission_id,author,th,'withdraw-request') then raise exception 'Withdrawal failed';end if;
 if (select status from public.pb_book_revisions where id=rid)<>'permissions_pending' then raise exception 'Unexpected publication state';end if;
 raise notice 'PASS: RLS, client-denied grants, atomic deduplication, staff authorization, owner/revision boundaries, permission replay/withdrawal';
end $$;
reset role;
rollback;
