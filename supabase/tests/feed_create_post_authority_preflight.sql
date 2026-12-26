\set ON_ERROR_STOP on
begin;
\ir feed_public_authority_fixture.sql

do $$
declare
  insert_policy_count integer;
  select_policy_count integer;
  policy_roles name[];
  policy_check text;
  constraint_count integer;
  profile_fk_target text;
  album_fk_target text;
  rls_enabled boolean;
begin
  if to_regclass('public.feed_posts') is null then
    raise exception 'Canonical feed_posts table is missing from repository-owned migration history.';
  end if;

  select c.relrowsecurity into rls_enabled
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='feed_posts';
  if not coalesce(rls_enabled,false) then
    raise exception 'feed_posts must have RLS enabled.';
  end if;

  select count(*) into insert_policy_count
  from pg_policies
  where schemaname='public' and tablename='feed_posts' and cmd='INSERT' and permissive='PERMISSIVE';
  if insert_policy_count<>1 then
    raise exception 'feed_posts must expose exactly one INSERT policy; got %.', insert_policy_count;
  end if;

  select roles,with_check into policy_roles,policy_check
  from pg_policies
  where schemaname='public' and tablename='feed_posts' and cmd='INSERT' and permissive='PERMISSIVE'
  limit 1;
  if policy_roles <> array['authenticated'::name] then
    raise exception 'feed_posts INSERT policy must be authenticated-only.';
  end if;
  if policy_check !~ 'auth.uid' or policy_check !~ 'user_id' then
    raise exception 'feed_posts INSERT policy must bind ownership to auth.uid().';
  end if;

  if (select count(*) from pg_policies where schemaname='public' and tablename='feed_posts' and cmd='INSERT') <> 3
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='feed_posts' and policyname='feed_posts_require_writer_session' and cmd='INSERT' and permissive='RESTRICTIVE' and roles='{authenticated}' and with_check ilike '%feed_writer_active%')
    or not exists(select 1 from pg_policies where schemaname='public' and tablename='feed_posts' and policyname='feed_story_explicit_audience' and cmd='INSERT' and permissive='RESTRICTIVE' and roles='{authenticated}' and with_check ilike '%can_publish_feed_publicly%') then
      raise exception 'Expected exactly one base INSERT grant and two restrictive writer/audience guards';
  end if;

  select count(*) into select_policy_count
  from pg_policies
  where schemaname='public' and tablename='feed_posts' and cmd='SELECT'
    and policyname in ('feed_posts_select_public','feed_posts_select_owner');
  if select_policy_count<>2 then
    raise exception 'feed_posts canonical public/owner SELECT policies are incomplete.';
  end if;

  if not has_table_privilege('anon','public.feed_posts','SELECT')
     or has_table_privilege('anon','public.feed_posts','INSERT')
     or has_table_privilege('anon','public.feed_posts','UPDATE')
     or has_table_privilege('anon','public.feed_posts','DELETE') then
    raise exception 'Anonymous Feed grants must be SELECT-only.';
  end if;
  if not has_table_privilege('authenticated','public.feed_posts','SELECT')
     or not has_table_privilege('authenticated','public.feed_posts','INSERT') then
    raise exception 'Authenticated Feed SELECT/Create Post grants are missing.';
  end if;
  if has_table_privilege('authenticated','public.feed_posts','UPDATE')
     or has_table_privilege('authenticated','public.feed_posts','DELETE') then
    raise exception 'Edit/Delete privileges must remain absent until their dedicated Phase 6 authority.';
  end if;

  select count(*) into constraint_count
  from pg_constraint
  where conrelid='public.feed_posts'::regclass
    and conname in (
      'feed_posts_post_type_nonempty_check',
      'feed_posts_visibility_check',
      'feed_posts_content_present_check'
    );
  if constraint_count<>3 then
    raise exception 'Feed post integrity constraints are incomplete.';
  end if;

  select ref.relname into profile_fk_target
  from pg_constraint c join pg_class ref on ref.oid=c.confrelid
  where c.conrelid='public.feed_posts'::regclass
    and c.conname='feed_posts_user_id_fkey' and c.contype='f';
  select ref.relname into album_fk_target
  from pg_constraint c join pg_class ref on ref.oid=c.confrelid
  where c.conrelid='public.feed_posts'::regclass
    and c.conname='feed_posts_album_id_fkey' and c.contype='f';

  if profile_fk_target is distinct from 'profiles' then
    raise exception 'Feed owner lineage must reference canonical profiles; got %.', profile_fk_target;
  end if;
  if album_fk_target is distinct from 'profile_albums' then
    raise exception 'Feed album lineage must reference canonical profile_albums; got %.', album_fk_target;
  end if;
end;
$$;

insert into auth.users(id,email)
values
  ('00000000-0000-0000-0000-00000000f301','feed-create-owner@example.invalid'),
  ('00000000-0000-0000-0000-00000000f302','feed-create-other@example.invalid')
on conflict(id) do nothing;

insert into public.profiles(id,username,full_name,profile_visibility)
values
  ('00000000-0000-0000-0000-00000000f301','feed-create-owner','Feed Create Owner','private'),
  ('00000000-0000-0000-0000-00000000f302','feed-create-other','Feed Create Other','private')
on conflict(id) do update set username=excluded.username,full_name=excluded.full_name;

select pg_temp.prepare_verified_feed_actor('00000000-0000-0000-0000-00000000f302');
select pg_temp.prepare_verified_feed_actor('00000000-0000-0000-0000-00000000f301');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000f301',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-0000-0000-00000000f301','role','authenticated','session_id',md5('00000000-0000-0000-0000-00000000f301')::uuid)::text,true);

insert into public.feed_posts(user_id,post_type,body,visibility)
values ('00000000-0000-0000-0000-00000000f301','community','Create Post authority preflight','public');

do $$
begin
  begin
    insert into public.feed_posts(user_id,post_type,body,visibility)
    values ('00000000-0000-0000-0000-00000000f302','community','Unauthorized ownership assignment','public');
    raise exception 'Create Post allowed an authenticated user to assign another owner.';
  exception
    when insufficient_privilege then null;
  end;
end;
$$;

reset role;
-- Missing verified-public authority, minor, expired and withdrawn decisions must
-- each fail at the database boundary even when the member/session is active.
do $$
declare other_id uuid := '00000000-0000-0000-0000-00000000f302';
begin
  update private.feed_public_authority set age_band='minor' where actor=other_id;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000f302',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-0000-0000-00000000f302','role','authenticated','session_id',md5('00000000-0000-0000-0000-00000000f302')::uuid)::text,true);
do $$ begin
  if public.can_publish_feed_publicly() then raise exception 'Minor gained public publishing authority'; end if;
  begin
    insert into public.feed_posts(user_id,post_type,body,visibility) values(auth.uid(),'community','Minor public','public');
    raise exception 'Minor public insert was permitted';
  exception when insufficient_privilege then null;
  end;
  insert into public.feed_posts(user_id,post_type,body,visibility) values(auth.uid(),'community','Permitted private story','private');
end $$;
reset role;
update private.feed_public_authority set age_band='adult',public_scope_verified_at=statement_timestamp()+interval '1 hour'
where actor='00000000-0000-0000-0000-00000000f302';
set local role authenticated;
do $$ begin
  if public.can_publish_feed_publicly() then raise exception 'Future verification gained current public authority'; end if;
  begin
    insert into public.feed_posts(user_id,post_type,body,visibility) values(auth.uid(),'community','Unverified public','public');
    raise exception 'Unverified public insert permitted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
update private.feed_public_authority set public_scope_verified_at=statement_timestamp()-interval '1 hour',
valid_until=statement_timestamp()-interval '1 second' where actor='00000000-0000-0000-0000-00000000f302';
set local role authenticated;
do $$ begin
  if public.can_publish_feed_publicly() then raise exception 'Expired consent gained public authority'; end if;
end $$;
reset role;
update private.feed_public_authority set valid_until=statement_timestamp()+interval '1 hour',revoked_at=statement_timestamp()
where actor='00000000-0000-0000-0000-00000000f302';
set local role authenticated;
do $$ begin
  if public.can_publish_feed_publicly() then raise exception 'Revoked consent gained public authority'; end if;
end $$;
reset role;
delete from private.feed_public_authority where actor='00000000-0000-0000-0000-00000000f302';
set local role authenticated;
do $$ begin
  if public.can_publish_feed_publicly() then raise exception 'No decision gained public authority'; end if;
end $$;
reset role;
delete from auth.sessions where user_id='00000000-0000-0000-0000-00000000f302';
set local role authenticated;
do $$ begin
  begin
    insert into public.feed_posts(user_id,post_type,body,visibility) values(auth.uid(),'community','Revoked session','private');
    raise exception 'Revoked-session private insert permitted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
