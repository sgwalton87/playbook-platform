begin;

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-000000000701', 'workspace-owner@example.invalid'),
  ('0a000000-0000-4000-8000-000000000702', 'workspace-peer@example.invalid');
insert into public.profiles (id, username, role, profile_mode, onboarding_completed) values
  ('0a000000-0000-4000-8000-000000000701', 'workspace-receipt-owner', 'scholar', 'scholar', true),
  ('0a000000-0000-4000-8000-000000000702', 'workspace-receipt-peer', 'scholar', 'scholar', true)
on conflict (id) do update set username = excluded.username, role = excluded.role,
  profile_mode = excluded.profile_mode, onboarding_completed = excluded.onboarding_completed;

do $$
begin
  if has_function_privilege('anon',
    'public.create_application_workspace_receipt(text,text,text,text,date,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'Anonymous users can execute workspace creation';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '0a000000-0000-4000-8000-000000000701', true);

do $$
declare
  original record;
  retry record;
  tasks jsonb := '[{"task_key":"review","title":"Review","due_at":null}]';
begin
  select * into strict original from public.create_application_workspace_receipt(
    'synthetic-m7-receipt', 'opportunity', 'Synthetic opportunity', 'college', null, tasks, '["first"]');
  if original.delivered or original.receipt_provenance <> '["first"]'::jsonb then
    raise exception 'First write did not return a pending receipt';
  end if;
  update public.application_workspace_tasks set status = 'COMPLETE' where workspace_id = original.workspace_id;
  update public.application_workspaces set status = 'ready', delivery_state = 'DELIVERED', provenance = '["delivered"]'
    where id = original.workspace_id;
  select * into strict retry from public.create_application_workspace_receipt(
    'synthetic-m7-receipt', 'opportunity', 'Synthetic opportunity', 'college', null, tasks, '["retry"]');
  if retry.workspace_id is distinct from original.workspace_id or not retry.delivered
    or retry.receipt_provenance <> '["delivered"]'::jsonb then
    raise exception 'Matching retry did not return the stored receipt';
  end if;
  begin
    perform public.create_application_workspace_receipt(
      'synthetic-m7-receipt', 'opportunity', 'Synthetic opportunity', 'college', null,
      '[{"task_key":"review","title":"Changed","due_at":null}]', '[]');
    raise exception 'Changed payload returned a receipt';
  exception when unique_violation then
    null;
  end;
  if (select count(*) from public.application_workspaces where idempotency_key = 'synthetic-m7-receipt') <> 1
    or (select count(*) from public.application_workspace_tasks
        where workspace_id = original.workspace_id and status = 'COMPLETE' and title = 'Review') <> 1 then
    raise exception 'A replay changed the saved workspace or checklist';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '0a000000-0000-4000-8000-000000000702', true);
do $$
begin
  if exists (select 1 from public.application_workspaces where idempotency_key = 'synthetic-m7-receipt') then
    raise exception 'A peer can read the owner receipt';
  end if;
end $$;

reset role;
update public.profiles set onboarding_completed = false where id = '0a000000-0000-4000-8000-000000000701';
set local role authenticated;
select set_config('request.jwt.claim.sub', '0a000000-0000-4000-8000-000000000701', true);
do $$
begin
  perform public.create_application_workspace_receipt(
    'synthetic-m7-receipt', 'opportunity', 'Synthetic opportunity', 'college', null,
    '[{"task_key":"review","title":"Review","due_at":null}]', '[]');
  raise exception 'Revoked learner received a receipt';
exception when insufficient_privilege then
  null;
end $$;

rollback;
