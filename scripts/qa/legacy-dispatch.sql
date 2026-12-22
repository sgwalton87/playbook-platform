-- Disposable CI only. Exercise the actual migration with one pending request,
-- then roll back fixture and DDL together before the normal upgrade replay.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable', true) is distinct from 'local-ci' then
    raise exception 'This fixture requires the guarded local database workflow';
  end if;
end $$;

insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-00000000dc01','case-owner@example.invalid'),
  ('00000000-0000-4000-8000-00000000dc02','case-parent@example.invalid');
insert into public.profiles(id,username,role,profile_mode,onboarding_completed)
values ('00000000-0000-4000-8000-00000000dc01','dispatch_fixture','scholar','scholar',true)
on conflict(id) do update set role='scholar',profile_mode='scholar',onboarding_completed=true;
insert into public.application_workspaces(id,scholar_id,opportunity_name,opportunity_type,idempotency_key)
values ('00000000-0000-4000-8000-00000000dc03','00000000-0000-4000-8000-00000000dc01',
        'Local application','scholarship','dispatch-workspace-test');
insert into public.support_relationships(id,scholar_id,supporter_id,supporter_email,relationship,permissions,status)
values ('00000000-0000-4000-8000-00000000dc04','00000000-0000-4000-8000-00000000dc01',
        '00000000-0000-4000-8000-00000000dc02','case-parent@example.invalid','parent_guardian','["support_tasks"]','active');
insert into public.application_support_requests(id,scholar_id,application_workspace_id,support_relationship_id,category,summary,idempotency_key)
values ('00000000-0000-4000-8000-00000000dc05','00000000-0000-4000-8000-00000000dc01',
        '00000000-0000-4000-8000-00000000dc03','00000000-0000-4000-8000-00000000dc04',
        'OTHER','Legacy request','dispatch-legacy-test');

\i :upgrade_file

-- Positive control: a new request under the same permissions can be claimed once.
insert into public.application_support_requests(id,scholar_id,application_workspace_id,support_relationship_id,category,summary,idempotency_key)
values ('00000000-0000-4000-8000-00000000dc06','00000000-0000-4000-8000-00000000dc01',
        '00000000-0000-4000-8000-00000000dc03','00000000-0000-4000-8000-00000000dc04',
        'OTHER','New request','dispatch-fresh-test');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000dc01',true);
do $$
begin
  if public.claim_application_support_dispatch('00000000-0000-4000-8000-00000000dc05') is distinct from false then
    raise exception 'Legacy pending request could be dispatched again';
  end if;
  if public.claim_application_support_dispatch('00000000-0000-4000-8000-00000000dc06') is distinct from true then
    raise exception 'First claim failed for an eligible fresh request';
  end if;
  if public.claim_application_support_dispatch('00000000-0000-4000-8000-00000000dc06') is distinct from false then
    raise exception 'Repeated fresh request could be dispatched again';
  end if;
end $$;
reset role;
do $$
begin
  if (select count(*) from private.application_support_dispatch_claims
       where owner_id='00000000-0000-4000-8000-00000000dc01'
         and request_key in ('dispatch-legacy-test','dispatch-fresh-test')) <> 2 then
    raise exception 'Expected one claim per key';
  end if;
end $$;
rollback;
\echo PASS legacy backfill and single-claim dispatch, no provider contacted
