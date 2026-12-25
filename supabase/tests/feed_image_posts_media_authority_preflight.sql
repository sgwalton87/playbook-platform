\set ON_ERROR_STOP on
begin;
\ir feed_public_authority_fixture.sql

do $$
declare
  bucket_public boolean;
  bucket_limit bigint;
  bucket_mimes text[];
  read_policy_count integer;
  upload_policy_count integer;
  upload_roles name[];
  upload_check text;
begin
  select public,file_size_limit,allowed_mime_types
    into bucket_public,bucket_limit,bucket_mimes
  from storage.buckets
  where id='photos';

  if bucket_public is distinct from true then
    raise exception 'photos bucket must be public-read.';
  end if;
  if bucket_limit is distinct from 10485760 then
    raise exception 'photos bucket must enforce a 10 MiB file-size limit; got %.', bucket_limit;
  end if;
  if bucket_mimes is distinct from array['image/jpeg','image/png','image/webp']::text[] then
    raise exception 'photos bucket MIME allowlist is incorrect: %.', bucket_mimes;
  end if;

  select count(*) into read_policy_count
  from pg_policies
  where schemaname='storage'
    and tablename='objects'
    and cmd='SELECT'
    and coalesce(qual,'') ilike '%photos%';
  if read_policy_count<>1 then
    raise exception 'photos must expose exactly one SELECT policy; got %.', read_policy_count;
  end if;

  select count(*) into upload_policy_count
  from pg_policies
  where schemaname='storage'
    and tablename='objects'
    and cmd='INSERT'
    and not (policyname='story_assets_upload_boundary' and permissive='RESTRICTIVE' and cmd='INSERT')
    and coalesce(with_check,'') ilike '%photos%';
  if upload_policy_count<>1 then
    raise exception 'photos must expose exactly one INSERT grant; got %.', upload_policy_count;
  end if;

  select roles,with_check into upload_roles,upload_check
  from pg_policies
  where schemaname='storage'
    and tablename='objects'
    and cmd='INSERT'
    and not (policyname='story_assets_upload_boundary' and permissive='RESTRICTIVE' and cmd='INSERT')
    and permissive='PERMISSIVE' and policyname='photos_owner_upload'
    and coalesce(with_check,'') ilike '%photos%'
  limit 1;

  if upload_roles is distinct from array['authenticated'::name] then
    raise exception 'photos upload policy must be authenticated-only.';
  end if;
  if upload_check !~ 'auth.uid' or upload_check !~ 'foldername' or upload_check !~ 'feed' or upload_check !~ 'gallery' then
    raise exception 'photos upload policy must enforce owner feed/gallery namespace.';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname='storage'
      and tablename='objects'
      and cmd in ('UPDATE','DELETE')
      and (
        coalesce(qual,'') ilike '%photos%'
        or coalesce(with_check,'') ilike '%photos%'
      )
  ) then
    raise exception 'Image Posts shall not receive UPDATE/DELETE Storage policies in this task.';
  end if;
end;
$$;

-- A restrictive policy can only narrow grants. Require it and exercise
-- effective INSERT permissions, including a successful gallery control.
do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname='storage' and tablename='objects'
      and policyname='story_assets_upload_boundary' and permissive='RESTRICTIVE'
      and cmd='INSERT' and roles @> array['anon','authenticated']::name[]
  ) then
    raise exception 'Missing story upload restriction';
  end if;
end $$;

insert into auth.users(id,email) values ('11111111-1111-4111-8111-111111111111','feed-image-certified@example.invalid');
insert into public.profiles(id,username) values ('11111111-1111-4111-8111-111111111111','feed_image_certified') on conflict(id) do update set username=excluded.username;
select pg_temp.prepare_verified_feed_actor('11111111-1111-4111-8111-111111111111');

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select set_config('request.jwt.claims',jsonb_build_object('sub','11111111-1111-4111-8111-111111111111','role','authenticated','session_id',md5('11111111-1111-4111-8111-111111111111')::uuid)::text,true);
do $$
declare
  path text := auth.uid()::text || '/feed/' || gen_random_uuid()::text;
  bucket text;
begin
  insert into storage.objects(bucket_id,name) values
    ('photos',auth.uid()::text || '/gallery/control.jpg'),
    ('story-images',path), ('story-videos',path);
  foreach bucket in array array['photos','feed-videos','story-images','story-videos'] loop
    begin
      insert into storage.objects(bucket_id,name)
      values (bucket,case when bucket like 'story-%' then gen_random_uuid()::text || '/feed/' || gen_random_uuid()::text else path end);
      raise exception 'Unexpected upload allowed in %',bucket;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
reset role;

rollback;
