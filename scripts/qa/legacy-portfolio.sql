-- Exercise pending portfolio changes against disposable legacy links.
\set ON_ERROR_STOP on
begin;
select set_config('test.local_host', :'HOST', true);
do $$
begin
  if current_setting('test.local_host') is distinct from '127.0.0.1'
     or current_setting('pbos.disposable',true) is distinct from 'local-ci'
     or exists (select from public.portfolio_shares) then
    raise exception 'Expected empty isolated CI portfolio';
  end if;
end $$;

insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-00000000ea31','share-owner@example.invalid'),
 ('00000000-0000-4000-8000-00000000ea32','share-viewer@example.invalid');
insert into public.profiles(id,username,full_name,bio,role,profile_mode,onboarding_completed)
values
 ('00000000-0000-4000-8000-00000000ea31','share_owner','Owner fixture','Only shared bio','scholar','scholar',true),
 ('00000000-0000-4000-8000-00000000ea32','share_viewer','Viewer fixture',null,'scholar','scholar',true);
insert into public.portfolio_shares(share_id,scholar_id,scholar_name,target_use,packet,status,expires_at)
select repeat(k,64),'00000000-0000-4000-8000-00000000ea31','Owner fixture','nil',
  '{"include_bio":true}'::jsonb,st,now()+ttl
from (values ('a','active',interval '1 day'),('b','revoked',interval '1 day'),
 ('c','active',interval '-1 day')) t(k,st,ttl);
create temporary table legacy_shares on commit drop as select * from public.portfolio_shares;
create temporary table legacy_acl on commit drop as
 select oid,proowner,proacl,proconfig from pg_proc where oid in
 ('private.create_nil_media_kit_share(jsonb,timestamptz)'::regprocedure,
  'private.resolve_portfolio_share(text)'::regprocedure);

\i :creation
\i :withdrawal

do $$
begin
  if exists (select * from legacy_shares except select * from public.portfolio_shares)
    or (select count(*) from public.portfolio_shares)<>3
    or exists (select * from legacy_acl except select oid,proowner,proacl,proconfig from pg_proc)
    or has_function_privilege('anon','public.create_nil_media_kit_share(jsonb,timestamptz)','execute')
    or has_function_privilege('anon','public.revoke_portfolio_share(text)','execute') then
    raise exception 'Unexpected record, owner, search path or grant change';
  end if;
end $$;

set local role anon;
do $$
begin
  if (select scholar from public.resolve_portfolio_share(repeat('a',64)))
       is distinct from '{"displayName":"Owner fixture","bio":"Only shared bio"}'::jsonb
    or exists(select from public.resolve_portfolio_share(repeat('b',64)))
    or exists(select from public.resolve_portfolio_share(repeat('c',64))) then
    raise exception 'Unexpected legacy projection or expired/revoked link';
  end if;
end $$;
reset role;

set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ea31';
do $$
declare issued text;
begin
  select share_id into strict issued from public.create_nil_media_kit_share('{"include_bio":true}',now()+interval '1 day');
  if issued !~ '^[a-f0-9]{64}$' then raise exception 'Unexpected new share format'; end if;
  perform set_config('test.new_share',issued,true);
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ea32';
do $$
begin
  if public.revoke_portfolio_share(current_setting('test.new_share')) is not false
     or not exists(select from public.resolve_portfolio_share(current_setting('test.new_share'))) then
    raise exception 'Wrong viewer authority';
  end if;
end $$;
select public.set_user_block('00000000-0000-4000-8000-00000000ea31',true);
do $$
begin
  if exists(select from public.resolve_portfolio_share(repeat('a',64)))
     or exists(select from public.resolve_portfolio_share(current_setting('test.new_share'))) then
    raise exception 'Block did not withdraw both links for signed-in viewer';
  end if;
end $$;
reset role;
set local request.jwt.claim.sub='';
set local role anon;
do $$
begin
  if exists(select from public.resolve_portfolio_share(repeat('a',64))) then
    raise notice 'Portfolio scope: active bearer link still resolves anonymously during account block';
  else
    raise notice 'Portfolio scope: anonymous resolution denied during block';
  end if;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ea32';
select public.set_user_block('00000000-0000-4000-8000-00000000ea31',false);
do $$
begin
  if not exists(select from public.resolve_portfolio_share(repeat('a',64)))
    or not exists(select from public.resolve_portfolio_share(current_setting('test.new_share'))) then
    raise exception 'Unblock did not restore active links';
  end if;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-00000000ea31';
do $$
begin
  if public.revoke_portfolio_share(current_setting('test.new_share')) is not true
    or public.revoke_portfolio_share(repeat('a',64)) is not true then
    raise exception 'Owner revocation failed';
  end if;
end $$;
reset role;
set local request.jwt.claim.sub='';
set local role anon;
do $$
begin
  if exists(select from public.resolve_portfolio_share(repeat('a',64)))
    or exists(select from public.resolve_portfolio_share(current_setting('test.new_share'))) then
    raise exception 'Revoked links still visible';
  end if;
end $$;
rollback;
\echo 'Portfolio upgrade PASS: historical rows, grants, projection, expiry, issuance, block, unblock and owner revocation.'
