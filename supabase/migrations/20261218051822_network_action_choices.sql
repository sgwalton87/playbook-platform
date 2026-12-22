-- A private preference for an action, never a request or a grant of access.
create table private.network_action_choices (
  owner_id uuid not null references auth.users(id) on delete cascade,
  action_key text not null check (action_key in ('follow_up','invite','team','request','permissions')),
  decision text not null check (decision in ('undecided','planned','later','dismissed')),
  previous text check (previous in ('undecided','planned','later','dismissed')),
  revision uuid not null,
  primary key (owner_id,action_key)
);
alter table private.network_action_choices enable row level security;
revoke all on private.network_action_choices from public, anon, authenticated;

create function private.network_action_choice(owner_check uuid, target text, expected uuid, command text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  saved private.network_action_choices;
begin
  if actor is null or actor is distinct from owner_check
     or private.current_user_is_onboarded_learner() is not true then
    raise insufficient_privilege;
  end if;
  if target is null or target not in ('follow_up','invite','team','request','permissions')
     or command is null or command not in ('read','planned','later','dismissed','undo') then
    raise invalid_parameter_value;
  end if;
  select * into saved from private.network_action_choices
    where owner_id=actor and action_key=target for update;
  if command <> 'read' then
    if saved.revision is distinct from expected then
      raise exception 'Reload the current choice';
    end if;
    if command='undo' then
      if saved.previous is null then raise invalid_parameter_value; end if;
      saved.decision := saved.previous;
      saved.previous := null;
    elsif command is distinct from saved.decision then
      saved.previous := coalesce(saved.decision,'undecided');
      saved.decision := command;
    end if;
    saved.revision := gen_random_uuid();
    if expected is null then
      insert into private.network_action_choices values(actor,target,saved.decision,saved.previous,saved.revision);
    else
      update private.network_action_choices
        set decision=saved.decision, previous=saved.previous, revision=saved.revision
        where owner_id=actor and action_key=target;
    end if;
  end if;
  return jsonb_build_object('decision',coalesce(saved.decision,'undecided'),
    'canUndo',saved.previous is not null,'revision',saved.revision);
end;
$$;
create function public.network_action_choice(owner_check uuid, target text, expected uuid, command text)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.network_action_choice(owner_check,target,expected,command);
$$;
revoke all on function private.network_action_choice(uuid,text,uuid,text),
  public.network_action_choice(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function private.network_action_choice(uuid,text,uuid,text),
  public.network_action_choice(uuid,text,uuid,text) to authenticated;
