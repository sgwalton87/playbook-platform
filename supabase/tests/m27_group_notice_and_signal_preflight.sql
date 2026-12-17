\set ON_ERROR_STOP on
begin;
create temporary table scenario (sender uuid, blocked uuid, control uuid, departed uuid, outsider uuid, group_id uuid);
insert into scenario select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
grant select on scenario to authenticated;
create temporary table ids (message_id uuid, blocked_notice uuid, control_notice uuid, departed_notice uuid, control_signal bigint);
grant select on ids to authenticated;
insert into auth.users(id,email)
select id,id || '@example.invalid' from scenario
cross join lateral unnest(array[sender,blocked,control,departed,outsider]) u(id);
insert into public.profiles(id,username,role)
select id,replace(id::text,'-',''),'scholar' from scenario
cross join lateral unnest(array[sender,blocked,control,departed,outsider]) u(id);
insert into public.groups(id,name,creator_id,is_private) select group_id,'Synthetic notices',sender,true from scenario;
insert into public.group_members(group_id,profile_id)
select group_id,id from scenario cross join lateral unnest(array[sender,blocked,control,departed]) u(id);

do $$
declare f scenario%rowtype; cid uuid; mid uuid;
begin
  select * into f from scenario;
  if not exists (
    select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='group_inbox_invalidations'
  ) then raise exception 'Group invalidations are missing from the Realtime publication'; end if;
  perform set_config('request.jwt.claim.sub',f.sender::text,true);
  cid := public.ensure_group_conversation(f.group_id);
  insert into public.pbos_messages(conversation_id,sender_id,body,idempotency_key)
  values (cid,f.sender,'Synthetic group notice','m27-queued-group-notice')
  returning id into mid;
  perform public.finalize_governed_message_delivery(mid,'[]');
  insert into ids select mid,
    (select id from public.pbos_notification_outbox where owner_id=f.blocked and event_key='message:'||mid),
    (select id from public.pbos_notification_outbox where owner_id=f.control and event_key='message:'||mid),
    (select id from public.pbos_notification_outbox where owner_id=f.departed and event_key='message:'||mid),
    (select revision from public.group_inbox_invalidations where viewer_id=f.control);
end;
$$;

set local role authenticated;
do $$
declare f scenario%rowtype; q ids%rowtype; signal_before bigint;
begin
  select * into f from scenario;
  select * into q from ids;
  if q.blocked_notice is null or q.control_notice is null or q.departed_notice is null then
    raise exception 'Fixture did not enqueue notices before access changed';
  end if;
  perform set_config('request.jwt.claim.sub',f.blocked::text,true);
  select revision into signal_before from public.group_inbox_invalidations where viewer_id=f.blocked;
  perform public.set_user_block(f.sender,true);
  if (select revision from public.group_inbox_invalidations where viewer_id=f.blocked)<=signal_before
     or exists(select 1 from public.group_inbox_invalidations where viewer_id<>f.blocked) then
    raise exception 'Block invalidation not delivered exclusively through the viewer-owned projection';
  end if;
  if exists (select 1 from public.pbos_notification_outbox where id=q.blocked_notice) then
    raise exception 'Blocked queued notice remained visible';
  end if;
  perform public.set_user_block(f.sender,false);
  if public.check_notification_delivery(q.blocked_notice) then raise exception 'Unblock reopened a revoked notice'; end if;
  if (public.finalize_notification_delivery(q.blocked_notice)).id is not null then
    raise exception 'Formerly blocked recipient received a previously queued notice';
  end if;

  perform set_config('request.jwt.claim.sub',f.control::text,true);
  if (select revision from public.group_inbox_invalidations where viewer_id=f.control)<>q.control_signal then
    raise exception 'Unrelated member received a block invalidation';
  end if;
  if not public.check_notification_delivery(q.control_notice) then raise exception 'Unrelated notice lost authority'; end if;
  if (public.finalize_notification_delivery(q.control_notice)).id is null then
    raise exception 'Unrelated notice did not deliver';
  end if;
end;
$$;
reset role;

delete from public.group_members gm using scenario f where gm.group_id=f.group_id and gm.profile_id=f.departed;
insert into public.group_members(group_id,profile_id) select group_id,departed from scenario;
do $$
declare q ids%rowtype;
begin
  select * into q from ids;
  if (select state from public.pbos_notification_outbox where id=q.departed_notice)<>'SUPPRESSED' then
    raise exception 'Member rejoining revived a notice queued before membership removal';
  end if;
end;
$$;
rollback;
