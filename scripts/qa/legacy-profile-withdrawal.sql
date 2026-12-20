-- Playbook OS Engineering, December 20, 2026. Disposable upgrade only.
-- Exercise the real viewer and owner commands across the withdrawal repair.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable',true) is distinct from 'local-ci' then
    raise exception 'Requires guarded local CI';
  end if;
end $$;
insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-00000000ac01','audience-owner@example.invalid');
insert into public.profiles(id,username,role,profile_mode,onboarding_completed,city)
values ('00000000-0000-4000-8000-00000000ac01','audience_owner','scholar','scholar',true,'Private city')
on conflict(id) do update set username=excluded.username,role=excluded.role,
  profile_mode=excluded.profile_mode,onboarding_completed=true,city=excluded.city;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000ac01';
do $$
begin
  if not exists (select from public.set_public_profile_visibility(true,'public-profile-v1')
                 where active_consent and profile_visibility='public') then
    raise exception 'Pre-upgrade publication failed';
  end if;
end $$;
reset role;
set local request.jwt.claim.sub = '';
set local role anon;
do $$
begin
  if not exists (select from public.get_public_scholar_profile('audience_owner')
                 where city is null and profile_visibility='public') then
    raise exception 'Expected a public projection with private city omitted';
  end if;
end $$;
reset role;
create temporary table prior_consent on commit drop as
  select * from public.public_profile_publication_consents
   where scholar_id='00000000-0000-4000-8000-00000000ac01';

\i :upgrade_file

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000ac01';
do $$
begin
  if not exists (select from public.get_public_profile_privacy_status() where active_consent) then
    raise exception 'Upgrade silently changed an existing choice';
  end if;
  for attempt in 1..2 loop
    if not exists (select from public.set_public_profile_visibility(false,null)
                   where profile_visibility='private' and active_consent is false
                     and revoked_at is not null and consent_version='public-profile-v1') then
      raise exception 'Withdrawal or retry failed';
    end if;
  end loop;
  begin
    perform public.set_public_profile_visibility(true,'obsolete');
    raise exception 'Obsolete consent restored visibility';
  exception when insufficient_privilege then null;
  end;
  if not exists (select from public.get_public_scholar_profile('audience_owner')
                 where city='Private city' and profile_visibility='private') then
    raise exception 'Owner lost private access';
  end if;
end $$;
reset role;
set local request.jwt.claim.sub = '';
set local role anon;
do $$
begin
  if exists (select from public.get_public_scholar_profile('audience_owner')) then
    raise exception 'Withdrawn profile still visible';
  end if;
  if has_function_privilege('anon','public.set_public_profile_visibility(boolean,text)','EXECUTE') then
    raise exception 'Anonymous publication grant';
  end if;
end $$;
reset role;
do $$
begin
  if (select count(*) from public.public_profile_publication_consents c
        join prior_consent p using(scholar_id,consent_version,consented_at)
       where c.revoked_at is not null and p.revoked_at is null) <> 1 then
    raise exception 'Original consent record missing or duplicated';
  end if;
end $$;
rollback;
\echo 'Legacy profile withdrawal, owner read, retry and anonymous visibility passed'
