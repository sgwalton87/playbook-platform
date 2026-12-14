-- Existing receipts predate review. Never backfill consent.
alter table private.achievement_command_receipts
  add column consent_at timestamptz,
  add column source text;
revoke execute on function private.create_achievement_with_evidence(uuid,uuid,jsonb) from authenticated;
revoke execute on function public.create_achievement_with_evidence(uuid,uuid,jsonb) from authenticated;

create function private.save_reviewed_achievement(request_key uuid, proposed jsonb, consent boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  saved public.achievements;
  replay boolean;
begin
  if actor is null or private.current_user_is_onboarded_learner() is not true then
    raise insufficient_privilege;
  end if;
  if consent is not true or request_key is null or proposed is null or
     coalesce(proposed->>'title','') !~ '[^[:space:]]' or
     coalesce(proposed->>'category','') = '' then
    raise invalid_parameter_value;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,0));
  select exists(select from private.achievement_command_receipts
    where actor_id=actor and request_id=request_key) into replay;
  saved := private.create_achievement_with_evidence(request_key,actor,proposed);
  perform 1 from public.playbook_records where id=saved.record_id and profile_id=actor
    and status='active' and deleted_at is null for update;
  if not found then raise insufficient_privilege; end if;
  if replay then
    perform 1 from private.achievement_command_receipts
      where actor_id=actor and request_id=request_key and consent_at is not null;
    if not found then raise exception 'Legacy receipt cannot be replayed'; end if;
  else
    update private.achievement_command_receipts set consent_at=clock_timestamp(),source='record_review'
      where actor_id=actor and request_id=request_key;
  end if;
  return jsonb_build_object('achievementId',saved.id,'recordId',saved.record_id,'created',not replay);
end $$;
revoke all on function private.save_reviewed_achievement(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.save_reviewed_achievement(uuid,jsonb,boolean) to authenticated;
create function public.save_reviewed_achievement(request_key uuid, proposed jsonb, consent boolean)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.save_reviewed_achievement(request_key,proposed,consent); $$;
revoke all on function public.save_reviewed_achievement(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.save_reviewed_achievement(uuid,jsonb,boolean) to authenticated;

-- Match the authenticated Record API on direct reads. Reject direct creation.
create policy active_learner_achievements on public.achievements as restrictive
  for all to authenticated using (
    private.current_user_is_onboarded_learner() and deleted_at is null and exists (
      select from public.playbook_records r where r.id=record_id and r.profile_id=auth.uid()
        and r.status='active' and r.deleted_at is null
    )
  );
create policy reviewed_achievement_inserts on public.achievements as restrictive
  for insert to authenticated with check (false);
