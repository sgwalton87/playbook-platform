-- The existing session predicate checks the JWT session id, owner and expiry.
-- Read only the caller's activation flag, even where profile RLS hides columns.
create function private.record_session_active()
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.has_active_feed_session() is true and exists (
    select 1 from public.profiles where id = auth.uid() and is_active is true
  );
$$;
revoke all on function private.record_session_active() from public, anon;
grant execute on function private.record_session_active() to authenticated;

create policy record_requires_active_session on public.playbook_records
as restrictive for all to authenticated
using ((select private.record_session_active()))
with check ((select private.record_session_active()));

-- The existing summary command runs as its definer and must check separately.
-- Keep its identity, consent, revision checks, receipt semantics and grants.
do $$
begin
  if to_regprocedure('private.correct_record_summary(uuid,timestamptz,uuid,text,boolean)') is null then
    raise exception 'Missing Record summary command';
  end if;
end;
$$;

create or replace function private.correct_record_summary(target uuid, revision timestamptz, request_key uuid, proposed text, consent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  current_revision timestamptz;
  prior bytea;
  signature bytea;
begin
  if who is null or private.current_user_is_onboarded_learner() is not true
    or private.record_session_active() is not true then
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
