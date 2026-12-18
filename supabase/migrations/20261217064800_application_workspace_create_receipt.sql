-- Make first workspace and checklist creation one owner-scoped transaction.
create or replace function public.create_application_workspace_receipt(
  requested_key text,
  requested_opportunity_id text,
  requested_name text,
  requested_type text,
  requested_deadline date,
  requested_tasks jsonb,
  requested_provenance jsonb
)
returns table(workspace_id uuid, delivered boolean, receipt_provenance jsonb)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  workspace public.application_workspaces%rowtype;
  expected_tasks jsonb;
  stored_tasks jsonb;
begin
  if owner_id is null then
    raise exception 'Application workspace access denied.' using errcode = '42501';
  end if;

  if nullif(btrim(requested_key), '') is null
    or nullif(btrim(requested_opportunity_id), '') is null
    or nullif(btrim(requested_name), '') is null
    or jsonb_typeof(requested_tasks) is distinct from 'array' then
    raise exception 'Application workspace request is invalid.' using errcode = '22023';
  end if;

  if jsonb_array_length(requested_tasks) not between 1 and 20 or exists (
    select 1
    from jsonb_to_recordset(requested_tasks) as task(task_key text, title text, due_at date)
    where nullif(btrim(task.task_key), '') is null or nullif(btrim(task.title), '') is null
  ) then
    raise exception 'Application tasks require stable keys and titles.' using errcode = '22023';
  end if;

  select jsonb_object_agg(task.task_key, jsonb_build_array(task.title, task.due_at))
    into expected_tasks
    from jsonb_to_recordset(requested_tasks) as task(task_key text, title text, due_at date);
  if (select count(*) from jsonb_object_keys(expected_tasks)) <> jsonb_array_length(requested_tasks) then
    raise exception 'Application task keys must be unique.' using errcode = '22023';
  end if;

  insert into public.application_workspaces (
    scholar_id, idempotency_key, opportunity_id, opportunity_name, opportunity_type, deadline, provenance
  )
  values (
    owner_id, requested_key, requested_opportunity_id, requested_name, requested_type,
    requested_deadline, requested_provenance
  )
  on conflict (scholar_id, idempotency_key) do nothing
  returning * into workspace;

  if found then
    insert into public.application_workspace_tasks (workspace_id, scholar_id, task_key, title, due_at, provenance)
    select workspace.id, owner_id, task.task_key, task.title, task.due_at, requested_provenance
    from jsonb_to_recordset(requested_tasks) as task(task_key text, title text, due_at date);
  else
    select candidate.* into workspace
    from public.application_workspaces candidate
    where candidate.scholar_id = owner_id and candidate.idempotency_key = requested_key;

    if not found then
      raise exception 'Application workspace access denied.' using errcode = '42501';
    end if;

    select jsonb_object_agg(task.task_key, jsonb_build_array(task.title, task.due_at))
      into stored_tasks
      from public.application_workspace_tasks task
      where task.workspace_id = workspace.id and task.scholar_id = owner_id;

    if row(workspace.opportunity_id, workspace.opportunity_name, workspace.opportunity_type, workspace.deadline, stored_tasks)
      is distinct from row(requested_opportunity_id, requested_name, requested_type, requested_deadline, expected_tasks) then
      raise exception 'This application workspace request was already used with different details.' using errcode = '23505';
    end if;
  end if;

  return query select workspace.id, workspace.delivery_state = 'DELIVERED', workspace.provenance;
end;
$$;

revoke all on function public.create_application_workspace_receipt(text, text, text, text, date, jsonb, jsonb)
  from public, anon;
grant execute on function public.create_application_workspace_receipt(text, text, text, text, date, jsonb, jsonb)
  to authenticated;
