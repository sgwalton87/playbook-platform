-- RLS returns zero rows for both revoked access and an eligible first visit.
-- Resolve eligibility and read under the same snapshot, retaining caller RLS.
create function public.read_record_summary(expected_owner uuid)
returns table(id uuid, summary text, updated_at timestamptz)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if expected_owner is null or auth.uid() is distinct from expected_owner
    or private.record_session_active() is not true
    or private.current_user_is_onboarded_learner() is not true then
    raise insufficient_privilege;
  end if;
  return query
    select r.id, r.summary, r.updated_at
      from public.playbook_records r
     where r.profile_id = expected_owner and r.status = 'active' and r.deleted_at is null
     limit 2;
end;
$$;
revoke all on function public.read_record_summary(uuid) from public, anon;
grant execute on function public.read_record_summary(uuid) to authenticated;
