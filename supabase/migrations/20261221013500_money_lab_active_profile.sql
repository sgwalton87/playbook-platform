-- Preserve room rows and the server capability contract. No new grants.
create or replace function public.money_lab_store(capability text, operation text, item jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  snapshot public.money_lab_rooms;
begin
  if caller is null or not exists (
    select 1 from public.money_lab_access
    where digest = sha256(convert_to(capability,'UTF8'))
  ) then raise insufficient_privilege; end if;
  -- Check each operation even when the room and session predate deactivation.
  if not exists (
    select 1 from public.profiles where id=caller and is_active is true
  ) then raise insufficient_privilege; end if;
  if operation = 'create' then
    if caller is distinct from (item->>'host_id')::uuid or not exists (
      select 1 from public.profiles where id=caller and role::text in ('admin','founder') and is_active is true
    ) then raise insufficient_privilege; end if;
    delete from public.money_lab_rooms where expires_at <= now();
    insert into public.money_lab_rooms(id,host_id,code_digest,join_until,expires_at,payload)
    values ((item->>'id')::uuid,caller,item->>'code_digest',now()+interval '15 minutes',now()+interval '2 hours',item->'payload');
    return 'true'::jsonb;
  elsif operation='read' then
    select * into snapshot from public.money_lab_rooms where expires_at>now() and
      (id=(item->>'id')::uuid or (code_digest=item->>'code_digest' and join_until>now()));
    if not found then return null; end if;
    return to_jsonb(snapshot);
  elsif operation='save' then
    update public.money_lab_rooms set revision=revision+1,payload=item->'payload'
      where id=(item->>'id')::uuid and revision=(item->>'revision')::integer and expires_at>now()
      and (not (item ? 'enroll') or join_until>now());
    return to_jsonb(found);
  elsif operation='close' then
    delete from public.money_lab_rooms where id=(item->>'id')::uuid and host_id=caller
      and revision=(item->>'revision')::integer;
    return to_jsonb(found);
  end if;
  raise invalid_parameter_value;
end $$;
revoke all on function public.money_lab_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.money_lab_store(text,text,jsonb) to authenticated;
