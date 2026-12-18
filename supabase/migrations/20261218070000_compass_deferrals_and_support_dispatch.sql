create table private.compass_deferrals (
  owner_id uuid not null references auth.users(id) on delete cascade,
  action_id text not null check (action_id in ('academic-next-step','trust-next-step','opportunity-next-step')),
  due_at timestamptz not null,
  primary key (owner_id, action_id)
);
alter table private.compass_deferrals enable row level security;
revoke all on private.compass_deferrals from public, anon, authenticated;

create function private.compass_deferral(owner_check uuid, target text, command text, defer_until timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  checked_at timestamptz := clock_timestamp();
  scheduled timestamptz;
begin
  if actor is null or actor is distinct from owner_check
     or private.current_user_is_onboarded_learner() is not true then
    raise insufficient_privilege;
  end if;
  if target is null or target not in ('academic-next-step','trust-next-step','opportunity-next-step')
     or command is null or command not in ('read','schedule','clear')
     or (command = 'schedule' and (defer_until is null
         or defer_until <= checked_at or defer_until > checked_at + interval '365 days'))
     or (command <> 'schedule' and defer_until is not null) then
    raise invalid_parameter_value;
  end if;
  if command = 'schedule' then
    insert into private.compass_deferrals values (actor, target, defer_until)
    on conflict (owner_id, action_id) do update set due_at = excluded.due_at;
  elsif command = 'clear' then
    delete from private.compass_deferrals where owner_id = actor and action_id = target;
  end if;
  select due_at into scheduled from private.compass_deferrals where owner_id = actor and action_id = target;
  return jsonb_build_object('dueAt', scheduled, 'checkedAt', checked_at);
end;
$$;

create function public.compass_deferral(owner_check uuid, target text, command text, defer_until timestamptz)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.compass_deferral(owner_check, target, command, defer_until);
$$;

revoke all on function private.compass_deferral(uuid,text,text,timestamptz),
  public.compass_deferral(uuid,text,text,timestamptz) from public, anon, authenticated;
grant execute on function private.compass_deferral(uuid,text,text,timestamptz),
  public.compass_deferral(uuid,text,text,timestamptz) to authenticated;

-- Retain the claim even if the request row is removed, so an old retry cannot send again.
create table private.application_support_dispatch_claims (
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_key text not null,
  primary key (owner_id, request_key)
);
alter table private.application_support_dispatch_claims enable row level security;
revoke all on private.application_support_dispatch_claims from public, anon, authenticated;

create function private.claim_application_support_dispatch(target uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  claimed_key text;
begin
  if actor is null or private.current_user_is_onboarded_learner() is not true then
    raise insufficient_privilege;
  end if;
  insert into private.application_support_dispatch_claims
    select actor, request.idempotency_key
    from public.application_support_requests request
    join public.application_workspaces workspace on workspace.id = request.application_workspace_id
    join public.support_relationships relationship on relationship.id = request.support_relationship_id
    where request.id = target and request.scholar_id = actor and workspace.scholar_id = actor
      and request.pbos_delivery_state = 'PENDING' and request.state = 'OPEN'
      and relationship.scholar_id = actor and relationship.status = 'active'
      and relationship.ended_at is null and relationship.permissions ? 'support_tasks'
    on conflict do nothing returning request_key into claimed_key;
  return claimed_key is not null;
end;
$$;
create function public.claim_application_support_dispatch(target uuid)
returns boolean language sql security invoker set search_path = '' as $$
  select private.claim_application_support_dispatch(target);
$$;

revoke all on function private.claim_application_support_dispatch(uuid),
  public.claim_application_support_dispatch(uuid) from public, anon, authenticated;
grant execute on function private.claim_application_support_dispatch(uuid),
  public.claim_application_support_dispatch(uuid) to authenticated;

-- Legacy pending rows may already have been sent without a recorded acknowledgement.
insert into private.application_support_dispatch_claims
  select scholar_id, idempotency_key from public.application_support_requests on conflict do nothing;
