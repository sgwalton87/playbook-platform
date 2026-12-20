-- Playbook OS Engineering, December 20, 2026. Disposable upgrade only.
-- Check an existing role-editor save across the advanced role resolution change.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable',true) is distinct from 'local-ci' then
    raise exception 'Requires guarded local CI';
  end if;
end $$;
insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-00000000ed01','editor-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000000ed02','editor-mentor@example.invalid');
insert into public.profiles(id,username,role,profile_mode,onboarding_completed)
values
  ('00000000-0000-4000-8000-00000000ed01','editor_owner','scholar','scholar',true),
  ('00000000-0000-4000-8000-00000000ed02','editor_mentor','mentor','mentor',true)
on conflict(id) do update set role=excluded.role,profile_mode=excluded.profile_mode,onboarding_completed=true;

-- Capture the actual starting revision, including a possible NULL.
create temporary table edit_start on commit drop as
  select editor_revision from public.profiles where id='00000000-0000-4000-8000-00000000ed01';
grant select on edit_start to authenticated;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000ed01';
do $$
begin
  perform public.confirm_profile_changes(auth.uid(),(select editor_revision from edit_start),
    '00000000-0000-4000-8000-00000000ed03','role','{"onboarding_data":{},"bio":"Prior save"}',true);
end $$;
reset role;
create temporary table prior_edit on commit drop as select * from private.profile_edit_receipts
  where actor='00000000-0000-4000-8000-00000000ed01';
grant select on prior_edit to authenticated;

\i :upgrade_file

set local role authenticated;
do $$
declare
  old_revision uuid;
  next_revision uuid;
  saved jsonb;
  edit_key constant uuid := '00000000-0000-4000-8000-00000000ed04';
  patch constant jsonb := '{"onboarding_data":{},"bio":"Advanced save"}';
begin
  select revision into strict old_revision from prior_edit;
  saved := public.confirm_profile_changes(auth.uid(),(select editor_revision from edit_start),
    '00000000-0000-4000-8000-00000000ed03','role','{"onboarding_data":{},"bio":"Prior save"}',true);
  if old_revision is null or (saved->>'revision')::uuid is distinct from old_revision then
    raise exception 'Prior receipt did not survive the upgrade';
  end if;
  saved := public.confirm_profile_changes(auth.uid(),old_revision,edit_key,'advanced',patch,true);
  next_revision := (saved->>'revision')::uuid;
  if next_revision is null or next_revision=old_revision or saved->>'saved' is distinct from 'true' then
    raise exception 'Eligible learner did not get a fresh revision';
  end if;
  if saved is distinct from public.confirm_profile_changes(auth.uid(),old_revision,edit_key,'advanced',patch,true) then
    raise exception 'Retry changed the advanced receipt';
  end if;
  begin
    perform public.confirm_profile_changes(auth.uid(),old_revision,edit_key,'advanced',
      '{"onboarding_data":{},"bio":"Conflicting retry"}',true);
    raise exception 'Changed payload accepted';
  exception when raise_exception then
    if sqlerrm <> 'Conflicting retry' then raise; end if;
  end;
  begin
    perform public.confirm_profile_changes(auth.uid(),old_revision,'00000000-0000-4000-8000-00000000ed05',
      'role','{"onboarding_data":{},"bio":"Stale draft"}',true);
    raise exception 'Stale role editor overwrote advanced save';
  exception when raise_exception then
    if sqlerrm <> 'Profile changed' then raise; end if;
  end;
  if not exists (select from public.profiles where id=auth.uid() and bio='Advanced save'
      and editor_revision=next_revision) then raise exception 'Final profile mismatch'; end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000ed02';
do $$
begin
  begin
    perform public.confirm_profile_changes(auth.uid(),(select editor_revision from public.profiles where id=auth.uid()),
      '00000000-0000-4000-8000-00000000ed06','advanced','{"onboarding_data":{}}',true);
    raise exception 'Mentor received advanced learner editing access';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.confirm_profile_changes('00000000-0000-4000-8000-00000000ed01',null,
      '00000000-0000-4000-8000-00000000ed07','role','{"onboarding_data":{}}',true);
    raise exception 'Cross-account edit permitted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$
begin
  if exists(select * from prior_edit except select * from private.profile_edit_receipts)
     or (select count(*) from private.profile_edit_receipts where actor='00000000-0000-4000-8000-00000000ed01') <> 2
     or exists(select from private.profile_edit_receipts where actor='00000000-0000-4000-8000-00000000ed02') then
    raise exception 'Expected exactly the original and advanced receipts';
  end if;
end $$;
rollback;
\echo 'Profile upgrade PASS: prior edit retained, learner retry stable, conflicting and stale edits denied, role and owner boundaries enforced.'
