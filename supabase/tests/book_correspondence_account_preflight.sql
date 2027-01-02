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
reset role;
delete from auth.sessions where id='00000000-0000-4000-8000-00000000cb01';
set local role authenticated;
do $$begin
 begin perform public.pb_book_account_command('my_requests');raise exception 'Revoked session accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$begin raise notice 'PASS book correspondence account intake: all three pathways, verified ownership, tracking, deduplication, private referral, revoked sessions';end $$;
rollback;
