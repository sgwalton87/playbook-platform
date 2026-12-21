-- Local only. Reuse the same prepared read across migration 16 and claim changes.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable', true) is distinct from 'local-ci' then
    raise exception 'This fixture requires the guarded local database workflow';
  end if;
end $$;

insert into auth.users(id,email)
values
 ('00000000-0000-0000-0000-00000000f601','feed-visibility-owner@example.invalid'),
 ('00000000-0000-0000-0000-00000000f602','feed-visibility-other@example.invalid')
;

-- Match the live session claim included in authenticated browser tokens.
insert into auth.sessions(id,user_id)
values
 ('00000000-0000-0000-0000-00000000f621','00000000-0000-0000-0000-00000000f601'),
 ('00000000-0000-0000-0000-00000000f622','00000000-0000-0000-0000-00000000f602');

insert into public.profiles(id,username,full_name,profile_visibility)
values
 ('00000000-0000-0000-0000-00000000f601','feed-visibility-owner','Feed Visibility Owner','private'),
 ('00000000-0000-0000-0000-00000000f602','feed-visibility-other','Feed Visibility Other','private')
on conflict(id) do update set username=excluded.username,full_name=excluded.full_name;

insert into public.feed_posts(id,user_id,post_type,body,visibility)
values
 ('00000000-0000-0000-0000-00000000f611','00000000-0000-0000-0000-00000000f601','community','Public visibility preflight','public'),
 ('00000000-0000-0000-0000-00000000f612','00000000-0000-0000-0000-00000000f601','community','Private visibility preflight','private')
;


insert into auth.sessions(id,user_id,not_after) values
  ('00000000-0000-0000-0000-00000000f623','00000000-0000-0000-0000-00000000f601',now()-interval '1 minute');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000f601',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000f601"}',true);
prepare directory_feed_read as
  select count(*) filter (where id='00000000-0000-0000-0000-00000000f611')=1 as public_ok,
         count(*) filter (where id='00000000-0000-0000-0000-00000000f612')=1 as private_ok
  from public.feed_posts where id in ('00000000-0000-0000-0000-00000000f611','00000000-0000-0000-0000-00000000f612');
execute directory_feed_read \gset
\if :private_ok
  \echo Pre-upgrade owner read established
\else
  do $$ begin raise exception 'Missing baseline owner row'; end $$;
\endif
reset role;
\i :upgrade_file
set local role authenticated;
execute directory_feed_read \gset
\if :public_ok
\else
  do $$ begin raise exception 'Public control missing after upgrade'; end $$;
\endif
\if :private_ok
  do $$ begin raise exception 'Unexpected private feed result for absent'; end $$;
\else
\endif
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'session_id','00000000-0000-0000-0000-00000000f621')::text,true);
execute directory_feed_read \gset
\if :public_ok
\else
  do $$ begin raise exception 'Public control missing after upgrade'; end $$;
\endif
\if :private_ok
\else
  do $$ begin raise exception 'Unexpected private feed result for live'; end $$;
\endif
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'session_id','00000000-0000-0000-0000-00000000f623')::text,true);
execute directory_feed_read \gset
\if :public_ok
\else
  do $$ begin raise exception 'Public control missing after upgrade'; end $$;
\endif
\if :private_ok
  do $$ begin raise exception 'Unexpected private feed result for expired'; end $$;
\else
\endif
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'session_id','00000000-0000-0000-0000-00000000f622')::text,true);
execute directory_feed_read \gset
\if :public_ok
\else
  do $$ begin raise exception 'Public control missing after upgrade'; end $$;
\endif
\if :private_ok
  do $$ begin raise exception 'Unexpected private feed result for different owner'; end $$;
\else
\endif
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'session_id','00000000-0000-0000-0000-00000000f624')::text,true);
execute directory_feed_read \gset
\if :public_ok
\else
  do $$ begin raise exception 'Public control missing after upgrade'; end $$;
\endif
\if :private_ok
  do $$ begin raise exception 'Unexpected private feed result for absent row'; end $$;
\else
\endif
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'session_id','00000000-0000-0000-0000-00000000f621')::text,true);
execute directory_feed_read \gset
\if :public_ok
\else
  do $$ begin raise exception 'Public control missing after upgrade'; end $$;
\endif
\if :private_ok
\else
  do $$ begin raise exception 'Unexpected private feed result for restored'; end $$;
\endif

\echo Prepared Feed read passed six session states after upgrade
reset role;
set local role anon;
execute directory_feed_read \gset
\if :private_ok
  do $$ begin raise exception 'Private row visible to anonymous role'; end $$;
\endif
\if :public_ok
  \echo Anonymous Feed control passed
\else
  do $$ begin raise exception 'Anonymous public control missing'; end $$;
\endif
deallocate directory_feed_read;
reset role;
rollback;
do $$
begin
 if to_regprocedure('private.has_active_feed_session()') is not null
    or exists(select from pg_policies where schemaname='public' and tablename='feed_posts'
              and policyname='feed_posts_require_active_private_read_session')
    or exists(select from public.feed_posts where id in ('00000000-0000-0000-0000-00000000f611','00000000-0000-0000-0000-00000000f612'))
 then raise exception 'Feed migration or test data survived fixture rollback'; end if;
 raise notice 'Feed policy, function and fixture rollback confirmed before ordered replay';
end $$;
