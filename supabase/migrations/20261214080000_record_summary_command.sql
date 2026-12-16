-- No free text or evidence contents in receipts.
create table private.record_summary_receipts (
  actor uuid references public.profiles(id) on delete cascade,
  request_key uuid,
  record_id uuid not null references public.playbook_records(id) on delete cascade,
  fingerprint bytea not null,
  source text not null default 'scholar_summary_command',
  consent_received_at timestamptz not null default clock_timestamp(),
  primary key (actor, request_key)
);
alter table private.record_summary_receipts enable row level security;
revoke all on private.record_summary_receipts from public, anon, authenticated;

create function private.correct_record_summary(target uuid, revision timestamptz, request_key uuid, proposed text, consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  current_revision timestamptz;
  prior bytea;
  signature bytea;
begin
  if who is null or private.current_user_is_onboarded_learner() is not true then
    raise insufficient_privilege;
  end if;
  if consent is not true or request_key is null or revision is null or not isfinite(revision)
    or (proposed is not null and (length(proposed)>600 or proposed !~ '[^[:space:]]')) then
    raise invalid_parameter_value;
  end if;
  select updated_at into current_revision from public.playbook_records
    where id=target and profile_id=who and deleted_at is null and status='active' for update;
  if not found then raise insufficient_privilege; end if;
  signature := sha256(convert_to(jsonb_build_array(target,extract(epoch from revision),proposed)::text,'UTF8'));
  select r.fingerprint into prior from private.record_summary_receipts r
    where r.actor=who and r.request_key=correct_record_summary.request_key;
  if found then
    if prior <> signature then raise exception 'Request conflict' using errcode='P0001'; end if;
    return target;
  end if;
  if current_revision is distinct from revision then raise exception 'Revision conflict' using errcode='P0001'; end if;
  insert into private.record_summary_receipts(actor,request_key,record_id,fingerprint)
    values(who,request_key,target,signature);
  update public.playbook_records set summary=proposed,updated_by=who where id=target;
  return target;
end $$;
revoke all on function private.correct_record_summary(uuid,timestamptz,uuid,text,boolean) from public,anon,authenticated;
grant execute on function private.correct_record_summary(uuid,timestamptz,uuid,text,boolean) to authenticated;
create function public.correct_record_summary(target uuid, revision timestamptz, request_key uuid, proposed text, consent boolean)
returns uuid language sql security invoker set search_path = ''
as $$ select private.correct_record_summary(target,revision,request_key,proposed,consent); $$;
revoke all on function public.correct_record_summary(uuid,timestamptz,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.correct_record_summary(uuid,timestamptz,uuid,text,boolean) to authenticated;

-- Historical observations only. The owner-writable source is not issuer authority.
create table private.record_claim_events (
  event_id bigint generated always as identity primary key,
  claim_id uuid not null,
  achievement_id uuid references public.achievements(id) on delete cascade,
  actor uuid,
  reported_verifier uuid,
  reported_at timestamptz,
  reported_status text,
  event_kind text not null,
  observed_at timestamptz not null default clock_timestamp()
);
alter table private.record_claim_events enable row level security;
revoke all on private.record_claim_events from public,anon,authenticated;
create function private.observe_record_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' and old.deleted_at is null and
    (tg_op='DELETE' or new.deleted_at is not null or
      (old.status='verified' and (new.status,new.verified_by,new.achievement_id,new.verified_at)
      is distinct from (old.status,old.verified_by,old.achievement_id,old.verified_at))) then
    insert into private.record_claim_events(claim_id,achievement_id,actor,reported_verifier,reported_at,reported_status,event_kind)
    select old.id,old.achievement_id,auth.uid(),old.verified_by,old.verified_at,old.status,'withdrawn'
    where exists(select 1 from public.achievements where id=old.achievement_id);
  end if;
  if tg_op <> 'DELETE' and new.deleted_at is null then
    insert into private.record_claim_events(claim_id,achievement_id,actor,reported_verifier,reported_at,reported_status,event_kind)
    values(new.id,new.achievement_id,auth.uid(),new.verified_by,new.verified_at,new.status,'reported');
  end if;
  return null;
end $$;
revoke all on function private.observe_record_claim() from public,anon,authenticated;
create trigger observe_record_claim after insert or update of status,verified_by,verified_at,achievement_id,deleted_at or delete
on public.verifications for each row execute function private.observe_record_claim();

-- Existing achievement creation inserts an empty record. Require the command for summary edits.
create function private.guard_record_summary() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated','anon') and
    ((tg_op='INSERT' and new.summary is not null) or
     (tg_op='UPDATE' and new.summary is distinct from old.summary)) then
    raise insufficient_privilege;
  end if;
  return new;
end $$;
revoke all on function private.guard_record_summary() from public,anon,authenticated;
create trigger guard_record_summary before insert or update on public.playbook_records
for each row execute function private.guard_record_summary();
