-- Playbook OS Engineering, December 20, 2026. Local disposable database only.
-- Seed the older writer's two-table shape before installing the receipt RPC.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable',true) is distinct from 'local-ci'
     or to_regprocedure('public.create_application_workspace_receipt(text,text,text,text,date,jsonb,jsonb)') is not null then
    raise exception 'Requires the pre-receipt localhost rehearsal';
  end if;
end $$;
insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-00000000ae01','workspace-replay@example.invalid');
insert into public.profiles(id,username,role,profile_mode,onboarding_completed)
values ('00000000-0000-4000-8000-00000000ae01','workspace_replay','scholar','scholar',true)
on conflict(id) do update set role='scholar',profile_mode='scholar',onboarding_completed=true;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000ae01';
insert into public.application_workspaces
  (id,scholar_id,opportunity_id,opportunity_name,opportunity_type,deadline,
   status,delivery_state,idempotency_key,provenance)
values ('00000000-0000-4000-8000-00000000ae02',auth.uid(),'local-opportunity',
        'Local application','college','2027-01-30','building','DELIVERED','local-replay','["original"]');
insert into public.application_workspace_tasks
  (workspace_id,scholar_id,task_key,title,due_at,status,completed_at,provenance)
values
  ('00000000-0000-4000-8000-00000000ae02',auth.uid(),'prepare','Prepare','2027-01-02','COMPLETE',now(),'["saved"]'),
  ('00000000-0000-4000-8000-00000000ae02',auth.uid(),'submit','Submit','2027-01-30','TODO',null,'["saved"]');
reset role;
create temporary table original_workspace on commit drop as select * from public.application_workspaces
  where id='00000000-0000-4000-8000-00000000ae02';
create temporary table original_tasks on commit drop as select * from public.application_workspace_tasks
  where workspace_id='00000000-0000-4000-8000-00000000ae02';

\i :upgrade_file

set local role authenticated;
do $$
declare
  receipt record;
  tasks jsonb := '[{"task_key":"submit","title":"Submit","due_at":"2027-01-30"},
                   {"task_key":"prepare","title":"Prepare","due_at":"2027-01-02"}]';
begin
  select * into strict receipt from public.create_application_workspace_receipt(
    'local-replay','local-opportunity','Local application','college','2027-01-30',tasks,'["new attempt"]');
  if receipt.workspace_id is distinct from '00000000-0000-4000-8000-00000000ae02'::uuid
    or receipt.delivered is distinct from true
    or receipt.receipt_provenance is distinct from '["original"]'::jsonb then
    raise exception 'Reordered retry did not recover the original delivered receipt';
  end if;
  begin
    perform public.create_application_workspace_receipt(
      'local-replay','local-opportunity','Local application','college','2027-01-30',
      jsonb_set(tasks,'{0,due_at}','"2027-01-29"'),'[]');
    raise exception 'Changed deadline accepted under the same key';
  exception when unique_violation then null;
  end;
end $$;
reset role;
do $$
begin
  if (select count(*) from public.application_workspaces
      where scholar_id='00000000-0000-4000-8000-00000000ae01') <> 1
    or (select count(*) from public.application_workspace_tasks
      where scholar_id='00000000-0000-4000-8000-00000000ae01') <> 2
    or exists(select * from original_workspace except select * from public.application_workspaces)
    or exists(select * from original_tasks except select * from public.application_workspace_tasks) then
    raise exception 'Legacy application or checklist changed on replay';
  end if;
end $$;
rollback;
\echo 'Workspace upgrade PASS: original receipt, reordered checklist, changed deadline rejected, saved progress retained.'
