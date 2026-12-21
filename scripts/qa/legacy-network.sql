-- Disposable CI only. Existing blocks and edges must survive row 31.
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
  ('00000000-0000-0000-0000-00000000e101','mutual-a@example.invalid'),
  ('00000000-0000-0000-0000-00000000e102','mutual-b@example.invalid'),
  ('00000000-0000-0000-0000-00000000e103','mutual-c@example.invalid'),
  ('00000000-0000-0000-0000-00000000e104','mutual-d@example.invalid')
on conflict(id) do nothing;

insert into public.profiles(id,username,full_name,profile_visibility)
values
  ('00000000-0000-0000-0000-00000000e101','mutual-a','Mutual A','public'),
  ('00000000-0000-0000-0000-00000000e102','mutual-b','Mutual B','public'),
  ('00000000-0000-0000-0000-00000000e103','mutual-c','Mutual C','public'),
  ('00000000-0000-0000-0000-00000000e104','mutual-d','Mutual D','public')
on conflict(id) do update set username=excluded.username,full_name=excluded.full_name,profile_visibility=excluded.profile_visibility;

insert into public.public_profile_publication_consents(scholar_id,consent_version,consented_at,revoked_at,updated_at)
values
  ('00000000-0000-0000-0000-00000000e101','public-profile-v1',now(),null,now()),
  ('00000000-0000-0000-0000-00000000e102','public-profile-v1',now(),null,now()),
  ('00000000-0000-0000-0000-00000000e103','public-profile-v1',now(),null,now()),
  ('00000000-0000-0000-0000-00000000e104','public-profile-v1',now(),null,now())
on conflict(scholar_id) do update set consent_version=excluded.consent_version,consented_at=excluded.consented_at,revoked_at=null,updated_at=excluded.updated_at;

-- A and B both connect to C. D has no overlap with A.
insert into public.user_connections(user_id,connected_user_id)
values
  ('00000000-0000-0000-0000-00000000e101','00000000-0000-0000-0000-00000000e103'),
  ('00000000-0000-0000-0000-00000000e103','00000000-0000-0000-0000-00000000e101'),
  ('00000000-0000-0000-0000-00000000e102','00000000-0000-0000-0000-00000000e103'),
  ('00000000-0000-0000-0000-00000000e103','00000000-0000-0000-0000-00000000e102')
on conflict(user_id,connected_user_id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000e101',true);


do $$
declare
  b constant uuid := '00000000-0000-0000-0000-00000000e102';
begin
  if (select mutual_count from public.get_network_mutual_connection_counts(array[b])) is distinct from 1 then
    raise exception 'Legacy overlap fixture does not have a common contact';
  end if;
  perform public.set_user_block(b,true);
  raise notice 'Legacy blocked target visible before upgrade = %',
    exists(select from public.get_network_mutual_connection_counts(array[b]));
end $$;
reset role;
\i :upgrade_file
set local role authenticated;

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-00000000e101';
  b constant uuid := '00000000-0000-0000-0000-00000000e102';
  c constant uuid := '00000000-0000-0000-0000-00000000e103';
  d constant uuid := '00000000-0000-0000-0000-00000000e104';
  overlap bigint;
begin
  if auth.uid() is distinct from a or exists(select from public.get_network_mutual_connection_counts(array[b,d]) where member_id=b)
     or (select mutual_count from public.get_network_mutual_connection_counts(array[b,d]) where member_id=d) is distinct from 0 then
    raise exception 'Existing block failed or unrelated zero-count target lost';
  end if;
  perform public.set_user_block(b,false);
  if (select mutual_count from public.get_network_mutual_connection_counts(array[b])) is distinct from 1 then
    raise exception 'Unblock failed to restore the pre-upgrade overlap';
  end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.set_user_block(a,true);
  perform set_config('request.jwt.claim.sub',a::text,true);
  if exists(select from public.get_network_mutual_connection_counts(array[b])) then
    raise exception 'Reverse block did not hide target';
  end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.set_user_block(a,false);
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.set_user_block(c,true);
  select mutual_count into strict overlap from public.get_network_mutual_connection_counts(array[b]);
  -- Record separately from candidate visibility until shared-edge policy is decided.
  raise notice 'Blocked shared contact contribution after upgrade = %', overlap;
  raise notice 'Legacy network block, zero-count control, unblock and reverse block passed';
end $$;
rollback;
