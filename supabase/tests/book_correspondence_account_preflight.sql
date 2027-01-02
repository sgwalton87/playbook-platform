\set ON_ERROR_STOP on
begin;
-- Disposable database only; all fictional fixtures rolled back.
do $$begin
 if has_function_privilege('anon','public.pb_book_account_command(text,jsonb)','execute') or
    has_table_privilege('authenticated','public.pb_book_requests','select,insert,update,delete') or
    has_table_privilege('authenticated','pb_book_private.settings','select,insert,update,delete') then raise exception 'Unsafe correspondence grants';end if;
 if (select intake_open from pb_book_private.settings where singleton) then raise exception 'Default gate must be closed';end if;
end $$;
insert into auth.users(id,email,email_confirmed_at,is_anonymous) values
 ('00000000-0000-4000-8000-00000000ca01','book-account-author@example.invalid',now(),false),
 ('00000000-0000-4000-8000-00000000ca02','book-account-other@example.invalid',now(),false),
 ('00000000-0000-4000-8000-00000000ca03','book-account-staff@example.invalid',now(),false);
insert into public.profiles(id,username,role,is_admin,is_active) values
 ('00000000-0000-4000-8000-00000000ca01','book-account-author','mentor',false,true),
 ('00000000-0000-4000-8000-00000000ca02','book-account-other','coach',false,true),
 ('00000000-0000-4000-8000-00000000ca03','book-account-staff','admin',true,true)
 on conflict(id) do update set role=excluded.role,is_admin=excluded.is_admin,is_active=excluded.is_active;
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('00000000-0000-4000-8000-00000000cb01','00000000-0000-4000-8000-00000000ca01',now(),now()),
 ('00000000-0000-4000-8000-00000000cb02','00000000-0000-4000-8000-00000000ca02',now(),now()),
 ('00000000-0000-4000-8000-00000000cb03','00000000-0000-4000-8000-00000000ca03',now(),now());
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ca01',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000ca01","session_id":"00000000-0000-4000-8000-00000000cb01","role":"authenticated"}',true);
do $$begin
 if (public.pb_book_account_command('status')->>'open')::boolean then raise exception 'Closed gate failed';end if;
 begin perform public.pb_book_account_command('receive','{}');raise exception 'Closed write accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
update pb_book_private.settings set intake_open=true where singleton;
set local role authenticated;
do $$
declare school jsonb; retry jsonb; r jsonb; letter jsonb; p jsonb; l jsonb;
begin
 p:='{"kind":"institution","name":"Fictional adult","role":"coach","organization":"Fictional School","organizationKind":"School","note":"Planning","adult":"yes","requested":"yes","email":"forged@example.invalid","owner_id":"00000000-0000-4000-8000-00000000ca02"}';
 school:=public.pb_book_account_command('receive',p);retry:=public.pb_book_account_command('receive',p);
 if school is distinct from retry then raise exception 'Dedup failed';end if;
 perform set_config('book.test.school',school->>'id',true);
 begin perform public.pb_book_account_command('receive',p||'{"adult":"no"}');raise exception 'Adult check failed';exception when invalid_parameter_value then null;end;
 p:='{"kind":"referral","name":"Fictional adult","referralName":"Fictional coach","referralRole":"Coach","adult":"yes","requested":"yes","referralPermission":"yes","note":"Warm introduction"}';
 begin perform public.pb_book_account_command('receive',p||'{"referralPermission":"no"}');raise exception 'Referral permission failed';exception when invalid_parameter_value then null;end;
 begin perform public.pb_book_account_command('receive',p||'{"note":"thirdparty@example.invalid"}');raise exception 'Private referral contact accepted';exception when invalid_parameter_value then null;end;
 r:=public.pb_book_account_command('receive',p);
 perform public.pb_book_account_command('receive','{"kind":"contributor","name":"Fictional adult","role":"coach","edition":"Volume I","adult":"yes","requested":"yes"}');
 l:=public.pb_book_account_command('my_requests');
 if jsonb_array_length(l)<>3 then raise exception 'Intake count failed';end if;
 if exists(select 1 from jsonb_array_elements(l) x where x ? 'email') then raise exception 'Requester list disclosed internal fields';end if;
 p:='{"edition":"Volume I","title":"Fictional letter","name":"Fictional adult","letter":"Fictional submission","adult":"yes","author":"yes"}';
 letter:=public.pb_book_account_command('submit',p);retry:=public.pb_book_account_command('submit',p);
 if letter is distinct from retry then raise exception 'Revision dedup failed';end if;
 perform set_config('book.test.letter',letter->>'id',true);
 l:=public.pb_book_account_command('my_revisions');
 if jsonb_array_length(l)<>1 then raise exception 'Revision count failed';end if;
 perform set_config('book.test.hash',l->0->>'content_hash',true);
 begin perform public.pb_book_account_command('staff_requests');raise exception 'Unauthorized staff read';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ca02',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000ca02","session_id":"00000000-0000-4000-8000-00000000cb02","role":"authenticated"}',true);
do $$begin
 if public.pb_book_account_command('my_requests')<>'[]'::jsonb or public.pb_book_account_command('my_revisions')<>'[]'::jsonb or public.pb_book_account_command('my_permissions')<>'[]'::jsonb then raise exception 'Cross-account read';end if;
 begin perform public.pb_book_account_command('author_decision',jsonb_build_object('revisionId',current_setting('book.test.letter'),'hash',current_setting('book.test.hash'),'action','withdraw','decisionConfirmed','yes'));raise exception 'Cross-account write';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ca03',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000ca03","session_id":"00000000-0000-4000-8000-00000000cb03","role":"authenticated"}',true);
do $$
declare l jsonb; school text:=current_setting('book.test.school'); letter text:=current_setting('book.test.letter');
begin
 l:=public.pb_book_account_command('staff_requests');
 if not exists(select 1 from jsonb_array_elements(l) x where x->>'id'=school and x->>'email'='book-account-author@example.invalid') then raise exception 'Verified account binding failed';end if;
 if not exists(select 1 from jsonb_array_elements(l) x where x->>'referral_name'='Fictional coach') then raise exception 'Referral details missing';end if;
 perform public.pb_book_account_command('staff_review',jsonb_build_object('id',school,'type','request','expectedStatus','received','status','in_review'));
 perform public.pb_book_account_command('staff_review',jsonb_build_object('id',letter,'type','revision','expectedStatus','received','status','in_review'));
 perform public.pb_book_account_command('staff_review',jsonb_build_object('id',letter,'type','revision','expectedStatus','in_review','status','editorial_reviewed'));
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ca01',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000ca01","session_id":"00000000-0000-4000-8000-00000000cb01","role":"authenticated"}',true);
do $$begin
 if not exists(select 1 from jsonb_array_elements(public.pb_book_account_command('my_requests')) x where x->>'id'=current_setting('book.test.school') and x->>'status'='in_review') then raise exception 'Tracking not updated';end if;
 perform public.pb_book_account_command('author_decision',jsonb_build_object('revisionId',current_setting('book.test.letter'),'hash',current_setting('book.test.hash'),'action','approve-text','decisionConfirmed','yes'));
end $$;

-- Exercise every staff queue beyond the previous 100-row cutoff, with ties
-- in created_at. The fixtures are rolled back with this isolated test.
reset role;
insert into public.pb_book_requests(id,owner_id,kind,email,name,consent_version,dedupe_key,recipient_key)
 select gen_random_uuid(),'00000000-0000-4000-8000-00000000ca01','institution','pagination@example.invalid','Fictional pagination','TEST',encode(sha256(convert_to('page-request-'||i,'UTF8')),'hex'),repeat('d',64)
 from generate_series(1,105) i;
insert into public.pb_book_revisions(owner_id,edition,title,name,letter,content_hash,terms_version)
 select '00000000-0000-4000-8000-00000000ca01','Volume I','Fictional pagination','Test','Fictional text',encode(sha256(convert_to('page-revision-'||i,'UTF8')),'hex'),'TEST'
 from generate_series(1,105) i;
insert into public.pb_book_permission_requests(revision_id,owner_id,scope,terms_version,terms_text,terms_hash,review_reference)
 select current_setting('book.test.letter')::uuid,'00000000-0000-4000-8000-00000000ca01','text-publication','TEST','Fictional agreement',encode(sha256(convert_to('page-permission-'||i,'UTF8')),'hex'),'TEST'
 from generate_series(1,105) i;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ca03',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000ca03","session_id":"00000000-0000-4000-8000-00000000cb03","role":"authenticated"}',true);
do $
declare op text; first_page jsonb; older_page jsonb; cursor_id text;
begin
 foreach op in array array['staff_requests','staff_revisions','staff_permissions'] loop
  first_page:=public.pb_book_account_command(op);
  if jsonb_array_length(first_page)<>101 then raise exception 'Pagination lookahead missing: %',op;end if;
  cursor_id:=first_page->99->>'id';
  older_page:=public.pb_book_account_command(op,jsonb_build_object('before',cursor_id));
  if jsonb_array_length(older_page)<5 then raise exception 'Older records unavailable: %',op;end if;
  if exists(select 1 from jsonb_array_elements(first_page) with ordinality a(x,n) cross join jsonb_array_elements(older_page) b(y) where a.n<=100 and a.x->>'id'=b.y->>'id') then raise exception 'Duplicate page records: %',op;end if;
 end loop;
end $;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ca02',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000ca02","session_id":"00000000-0000-4000-8000-00000000cb02","role":"authenticated"}',true);
do $begin
 if public.pb_book_account_command('my_requests',jsonb_build_object('before',current_setting('book.test.school'))) <> '[]'::jsonb then raise exception 'Foreign cursor exposed data';end if;
 begin perform public.pb_book_account_command('staff_requests',jsonb_build_object('before',current_setting('book.test.school')));raise exception 'Foreign staff cursor accepted';exception when insufficient_privilege then null;end;
end $;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ca01',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000ca01","session_id":"00000000-0000-4000-8000-00000000cb01","role":"authenticated"}',true);

reset role;
delete from auth.sessions where id='00000000-0000-4000-8000-00000000cb01';
set local role authenticated;
do $$begin
 begin perform public.pb_book_account_command('my_requests');raise exception 'Revoked session accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$begin raise notice 'PASS book correspondence account intake: all three pathways, verified ownership, tracking, deduplication, private referral, revoked sessions';end $$;
rollback;
