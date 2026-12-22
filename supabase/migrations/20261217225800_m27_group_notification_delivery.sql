-- Recheck canonical group-message authority before queued notices can be delivered.
create function private.lock_group_notice_pair(p_a uuid,p_b uuid)
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended(
    'group-notice:' || least(p_a,p_b)::text || ':' || greatest(p_a,p_b)::text,0
  ))
  where p_a is not null and p_b is not null and p_a<>p_b;
$$;
revoke all on function private.lock_group_notice_pair(uuid,uuid) from public,anon,authenticated;

create function private.lock_group_notice_block_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op='INSERT' then
    perform private.lock_group_notice_pair(new.blocker_id,new.blocked_user_id);
    return new;
  end if;
  perform private.lock_group_notice_pair(old.blocker_id,old.blocked_user_id);
  return old;
end;
$$;
revoke all on function private.lock_group_notice_block_change() from public,anon,authenticated;
create trigger lock_group_notice_block_change before insert or delete on public.user_blocks
for each row execute function private.lock_group_notice_block_change();

create function private.lock_queued_group_notice(p_owner uuid,p_key text,p_type text,p_payload jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.lock_group_notice_pair(p_owner,m.sender_id)
  from public.pbos_messages m
  where p_type='message' and p_payload->>'href' like '/messages?group=%'
    and m.id=case when p_key ~ '^message:[[:xdigit:]]{8}(-[[:xdigit:]]{4}){3}-[[:xdigit:]]{12}$'
                  then substring(p_key from 9)::uuid end;
$$;
revoke all on function private.lock_queued_group_notice(uuid,text,text,jsonb) from public,anon,authenticated;

create function private.can_deliver_group_notice(
  p_owner uuid, p_event_key text, p_event_type text, p_payload jsonb, p_queued_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_event_type <> 'message' or coalesce(p_payload->>'href','') not like '/messages?group=%'
      then true
    else exists (
      select 1
      from public.pbos_messages m
      join public.pbos_conversations c on c.id=m.conversation_id
      where m.id = case
          when p_event_key ~ '^message:[[:xdigit:]]{8}(-[[:xdigit:]]{4}){3}-[[:xdigit:]]{12}$'
          then substring(p_event_key from 9)::uuid
        end
        and c.conversation_kind='group'
        and m.delivery_state='DELIVERED'
        and m.sender_id<>p_owner
        and private.pbos_user_has_active_conversation_access(c.id,p_owner)
        and private.pbos_user_has_active_conversation_access(c.id,m.sender_id)
        and not private.user_block_exists(m.sender_id,p_owner)
        and not exists (
          select 1 from private.group_message_block_intervals i
          where ((i.blocker_id=m.sender_id and i.blocked_user_id=p_owner)
              or (i.blocked_user_id=m.sender_id and i.blocker_id=p_owner))
            and (
              i.ended_at>=p_queued_at
              or coalesce(m.group_recorded_at,m.created_at) between i.started_at and i.ended_at
            )
        )
    )
  end;
$$;
revoke all on function private.can_deliver_group_notice(uuid,text,text,jsonb,timestamptz) from public,anon,authenticated;

create function private.can_view_queued_notice(
  p_event_key text, p_event_type text, p_payload jsonb, p_queued_at timestamptz, p_state text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_state='DELIVERED' or (
    (p_state<>'SUPPRESSED' or coalesce(p_payload->>'href','') not like '/messages?group=%')
    and private.can_deliver_group_notice(auth.uid(),p_event_key,p_event_type,p_payload,p_queued_at)
  );
$$;
revoke all on function private.can_view_queued_notice(text,text,jsonb,timestamptz,text) from public,anon,authenticated;
grant execute on function private.can_view_queued_notice(text,text,jsonb,timestamptz,text) to authenticated;
alter policy "Owners view notification outbox" on public.pbos_notification_outbox
using (owner_id=(select auth.uid()) and private.can_view_queued_notice(event_key,event_type,event_payload,created_at,state));

create function private.suppress_departed_group_notices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.pbos_notification_outbox o
  set state='SUPPRESSED', last_error=null, next_attempt_at=null, processed_at=clock_timestamp()
  where o.event_type='message'
    and o.event_payload->>'href'='/messages?group=' || old.group_id::text
    and o.state in ('PENDING','FAILED','DIGEST_QUEUED')
    and (
      o.owner_id=old.profile_id
      or exists (
        select 1 from public.pbos_messages m
        join public.pbos_conversations c on c.id=m.conversation_id
        where c.group_id=old.group_id and m.sender_id=old.profile_id
          and o.event_key='message:' || m.id::text
      )
    );
  return null;
end;
$$;
revoke all on function private.suppress_departed_group_notices() from public,anon,authenticated;
create trigger suppress_departed_group_notices after delete or update of group_id,profile_id on public.group_members
for each row execute function private.suppress_departed_group_notices();

-- The drain checks this before publication. The finalizer independently checks again.
create function public.check_notification_delivery(requested_outbox_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  item public.pbos_notification_outbox%rowtype;
begin
  select * into item from public.pbos_notification_outbox
  where id=requested_outbox_id and owner_id=auth.uid() and state in ('PENDING','FAILED')
  for update;
  if not found then return false; end if;
  perform private.lock_queued_group_notice(item.owner_id,item.event_key,item.event_type,item.event_payload);
  if private.can_deliver_group_notice(item.owner_id,item.event_key,item.event_type,item.event_payload,item.created_at) then
    return true;
  end if;
  update public.pbos_notification_outbox
  set state='SUPPRESSED', last_error=null,next_attempt_at=null,processed_at=clock_timestamp()
  where id=item.id;
  return false;
end;
$$;
revoke all on function public.check_notification_delivery(uuid) from public,anon,authenticated;
grant execute on function public.check_notification_delivery(uuid) to authenticated;

create or replace function private.transition_notification_outbox(
  requested_outbox_id uuid,
  requested_state text
)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  outbox public.pbos_notification_outbox%rowtype;
  preference_mode text;
  digest_days integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;

  select * into outbox
    from public.pbos_notification_outbox
   where id=requested_outbox_id
     and owner_id=auth.uid()
   for update;

  if not found then
    raise exception 'Notification outbox item not found.' using errcode='P0002';
  end if;
  perform private.lock_queued_group_notice(outbox.owner_id,outbox.event_key,outbox.event_type,outbox.event_payload);
  if outbox.state in ('PENDING','FAILED','DIGEST_QUEUED')
     and not private.can_deliver_group_notice(outbox.owner_id,outbox.event_key,outbox.event_type,outbox.event_payload,outbox.created_at) then
    update public.pbos_notification_outbox
    set state='SUPPRESSED', last_error=null,next_attempt_at=null,processed_at=clock_timestamp()
    where id=outbox.id;
    return;
  end if;

  if outbox.state='DELIVERED' then
    raise exception 'Delivered notification cannot be reopened.' using errcode='22023';
  end if;
  if requested_state not in ('FAILED','SUPPRESSED','DIGEST_QUEUED') then
    raise exception 'Unsupported outbox transition.' using errcode='22023';
  end if;

  select mode into preference_mode
    from public.pbos_notification_preferences
   where owner_id=auth.uid()
     and notification_type=outbox.event_type;
  preference_mode := coalesce(preference_mode,'immediate');

  if requested_state='SUPPRESSED' then
    if outbox.state <> 'PENDING' or preference_mode <> 'muted' then
      raise exception 'Notification is not eligible for suppression.' using errcode='22023';
    end if;
    update public.pbos_notification_outbox
       set state='SUPPRESSED',
           last_error=null,
           next_attempt_at=null,
           processed_at=now()
     where id=outbox.id;
    return;
  end if;

  if requested_state='DIGEST_QUEUED' then
    if outbox.state <> 'PENDING' or preference_mode not in ('daily_digest','weekly_digest') then
      raise exception 'Notification is not eligible for digest delivery.' using errcode='22023';
    end if;
    digest_days := case when preference_mode='weekly_digest' then 7 else 1 end;
    update public.pbos_notification_outbox
       set state='DIGEST_QUEUED',
           last_error=null,
           next_attempt_at=now() + make_interval(days => digest_days),
           processed_at=null
     where id=outbox.id;
    return;
  end if;

  -- FAILED is intentionally retryable, but callers cannot inject error text or arbitrary retry timing.
  if outbox.state not in ('PENDING','FAILED') then
    raise exception 'Notification is not eligible for retry.' using errcode='22023';
  end if;
  update public.pbos_notification_outbox
     set state='FAILED',
         attempt_count=attempt_count+1,
         last_error='Delivery failed; retry available.',
         next_attempt_at=now() + (interval '1 minute' * power(2,least(attempt_count,6))),
         processed_at=null
   where id=outbox.id;
end;
$$;

create or replace function private.finalize_notification_delivery(
  requested_outbox_id uuid
)
returns public.pbos_notifications
language plpgsql
security definer
set search_path=''
as $$
declare
  outbox public.pbos_notification_outbox%rowtype;
  saved public.pbos_notifications%rowtype;
  base_priority text;
  trusted_priority text;
  trusted_provenance jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;

  select * into outbox
    from public.pbos_notification_outbox
   where id=requested_outbox_id
     and owner_id=auth.uid()
   for update;

  if not found then
    raise exception 'Notification outbox item not found.' using errcode='P0002';
  end if;

  if outbox.state='DELIVERED' then
    select * into saved
      from public.pbos_notifications
     where user_id=auth.uid()
       and source_event_key=outbox.event_key;
    return saved;
  end if;

  perform private.lock_queued_group_notice(outbox.owner_id,outbox.event_key,outbox.event_type,outbox.event_payload);
  if outbox.state in ('PENDING','FAILED','DIGEST_QUEUED')
     and not private.can_deliver_group_notice(outbox.owner_id,outbox.event_key,outbox.event_type,outbox.event_payload,outbox.created_at) then
    update public.pbos_notification_outbox
    set state='SUPPRESSED', last_error=null,next_attempt_at=null,processed_at=clock_timestamp()
    where id=outbox.id;
    return null;
  end if;

  if outbox.state='SUPPRESSED' and outbox.event_type='message'
     and outbox.event_payload->>'href' like '/messages?group=%' then
    return null;
  end if;

  if outbox.state not in ('PENDING','FAILED') then
    raise exception 'Outbox item is not deliverable.' using errcode='22023';
  end if;

  base_priority := case
    when outbox.event_payload->>'priority' in ('low','medium','high','urgent')
      then outbox.event_payload->>'priority'
    else 'medium'
  end;
  trusted_priority := case
    when outbox.attempt_count >= 3 then 'urgent'
    when outbox.attempt_count >= 2 and base_priority <> 'urgent' then 'high'
    else base_priority
  end;

  trusted_provenance := jsonb_build_array(jsonb_build_object(
    'source','notification_outbox',
    'outboxId',outbox.id,
    'eventKey',outbox.event_key,
    'authority','private.finalize_notification_delivery'
  ));

  insert into public.pbos_notifications(
    user_id,scholar_id,type,title,body,href,priority,read,delivery_status,source_event_key,provenance
  ) values (
    auth.uid(),auth.uid(),outbox.event_type,
    outbox.event_payload->>'title',outbox.event_payload->>'body',outbox.event_payload->>'href',
    trusted_priority,false,'in_app',outbox.event_key,trusted_provenance
  )
  on conflict(user_id,source_event_key)
  do update set
    type=excluded.type,
    title=excluded.title,
    body=excluded.body,
    href=excluded.href,
    priority=excluded.priority,
    delivery_status='in_app',
    provenance=excluded.provenance
  returning * into saved;

  update public.pbos_notification_outbox
     set state='DELIVERED',
         processed_at=now(),
         last_error=null,
         next_attempt_at=null,
         attempt_count=attempt_count+1
   where id=outbox.id;

  return saved;
end;
$$;
