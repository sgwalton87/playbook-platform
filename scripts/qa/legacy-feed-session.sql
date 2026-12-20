-- Playbook OS Engineering · December 20, 2026
-- Exercise pre-existing Feed records in a guarded transaction before ordered replay.
\set ON_ERROR_STOP on
begin;
select set_config('test.local_host', :'HOST', true);
do $$
begin
  if current_setting('test.local_host') is distinct from '127.0.0.1'
    or current_setting('pbos.disposable',true) is distinct from 'local-ci'
    or to_regprocedure('private.has_active_feed_session()') is not null
    or to_regprocedure('private.feed_post_visible_to_viewer(uuid)') is not null then
    raise exception 'Requires pre-upgrade disposable Feed database';
  end if;
end $$;

-- Match the two local identities in feed_timeline_visibility_preflight.sql.
insert into auth.users(id,email)
values
 ('00000000-0000-0000-0000-00000000f601','feed-visibility-owner@example.invalid'),
 ('00000000-0000-0000-0000-00000000f602','feed-visibility-other@example.invalid')
on conflict(id) do nothing;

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
on conflict(id) do nothing;


create temporary table original_posts on commit drop as
select * from public.feed_posts where user_id='00000000-0000-0000-0000-00000000f601';

\i :withdrawal
\i :revocation

do $$
begin
  if (select count(*) from original_posts) <> 2 or exists (
    select * from original_posts except select * from public.feed_posts
  ) then raise exception 'Upgrade changed existing posts'; end if;
  if (select count(*) from storage.buckets where not public and
    ((id='story-images' and file_size_limit=10485760) or
     (id='story-videos' and file_size_limit=52428800))) <> 2
    or (select count(*) from pg_policies where schemaname='storage' and tablename='objects'
       and permissive='RESTRICTIVE' and policyname in
       ('story_assets_no_client_read','story_assets_no_replace','story_assets_upload_boundary')) <> 3 then
    raise exception 'Missing private story storage restrictions';
  end if;
  if has_function_privilege('anon','private.has_active_feed_session()','execute')
    or has_function_privilege('anon','private.feed_post_visible_to_viewer(uuid)','execute') then
    raise exception 'Anonymous helper grant';
  end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-00000000f601';
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000f601","session_id":"00000000-0000-0000-0000-00000000f621"}';
do $$
begin
  if (select count(*) from public.feed_posts where user_id=auth.uid()) <> 2 then
    raise exception 'Live owner lost private or public post';
  end if;
end $$;
reset role;
update auth.sessions set not_after=statement_timestamp()-interval '1 minute'
where id='00000000-0000-0000-0000-00000000f621';
set local role authenticated;
do $$
begin
  if exists (select from public.feed_posts where id='00000000-0000-0000-0000-00000000f612')
    or not exists (select from public.feed_posts where id='00000000-0000-0000-0000-00000000f611') then
    raise exception 'Expiry must hide only the private post';
  end if;
end $$;
reset role;
-- Retire only the synthetic fixture session in this uncommitted transaction.
delete from auth.sessions where id='00000000-0000-0000-0000-00000000f621';
insert into auth.sessions(id,user_id) values
 ('00000000-0000-0000-0000-00000000f623','00000000-0000-0000-0000-00000000f601');
set local role authenticated;
do $$
begin
  if exists (select from public.feed_posts where id='00000000-0000-0000-0000-00000000f612') then
    raise exception 'New login restored access for revoked session';
  end if;
end $$;
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000f601","session_id":"00000000-0000-0000-0000-00000000f623"}';
do $$
begin
  if not exists (select from public.feed_posts where id='00000000-0000-0000-0000-00000000f612') then
    raise exception 'Fresh login failed to restore owner access';
  end if;
end $$;
set local request.jwt.claim.sub='00000000-0000-0000-0000-00000000f602';
set local request.jwt.claims='{"sub":"00000000-0000-0000-0000-00000000f602","session_id":"00000000-0000-0000-0000-00000000f622"}';
do $$
begin
  if (select count(*) from public.feed_posts where user_id='00000000-0000-0000-0000-00000000f601') <> 1 then
    raise exception 'Other account must see one public post';
  end if;
end $$;
select public.set_user_block('00000000-0000-0000-0000-00000000f601',true);
do $$
begin
  if exists (select from public.feed_posts where user_id='00000000-0000-0000-0000-00000000f601') then
    raise exception 'Block failed to withdraw post';
  end if;
end $$;
select public.set_user_block('00000000-0000-0000-0000-00000000f601',false);
do $$
begin
  if not exists (select from public.feed_posts where id='00000000-0000-0000-0000-00000000f611')
    or exists (select from public.feed_posts where id='00000000-0000-0000-0000-00000000f612') then
    raise exception 'Unblock must restore only public visibility';
  end if;
end $$;
rollback;
\echo 'Feed upgrade PASS: original posts, storage controls, expiry, revocation, new login, block and unblock.'
