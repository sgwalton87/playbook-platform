-- Restrictive policies intersect with existing owner policies. They confer no access.
create policy active_learner_record on public.playbook_records as restrictive
  for all to authenticated
  using (profile_id=auth.uid() and private.current_user_is_onboarded_learner()
         and deleted_at is null and status='active')
  with check (profile_id=auth.uid() and private.current_user_is_onboarded_learner());
create policy no_self_attested_timeline_insert on public.timeline_events as restrictive
  for insert to authenticated with check (verified is false);
create policy no_self_attested_timeline_update on public.timeline_events as restrictive
  for update to authenticated using (verified is false) with check (verified is false);

-- A single fresh snapshot resolves the specific evidence, its revision and issuer decision.
-- The caller gets no email, file links, scope identifiers or internal notes.
create function public.current_achievement_evidence(target uuid)
returns table(title text, issued_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select e.title, max(v.issued_at)
    from public.current_record_evidence() v
    join public.evidence e on e.id=v.evidence_id
    join public.achievements a on e.achievement_id=a.id
    join public.playbook_records r on a.record_id=r.id
   where a.id=target and r.profile_id=auth.uid()
     and r.status='active' and r.deleted_at is null and a.deleted_at is null and e.deleted_at is null
   group by e.id,e.title order by max(v.issued_at) desc,e.id limit 11;
$$;
revoke all on function public.current_achievement_evidence(uuid) from public,anon,authenticated;
grant execute on function public.current_achievement_evidence(uuid) to authenticated;
