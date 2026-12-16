create table private.achievement_revision_receipts (
  actor uuid references public.profiles(id) on delete cascade,
  request_key uuid,
  fingerprint bytea not null,
  consent_at timestamptz not null default clock_timestamp(),
  action text not null check (action in ('edit','remove')),
  primary key(actor,request_key)
);
revoke all on private.achievement_revision_receipts from public,anon,authenticated;
create policy reviewed_updates_only on public.achievements as restrictive
  for update to authenticated using (false);
create policy reviewed_removal_only on public.achievements as restrictive
  for delete to authenticated using (false);
create policy visible_achievement_timeline on public.timeline_events as restrictive
  for select to authenticated using (deleted_at is null and
    (achievement_id is null or exists (select from public.achievements a
      where a.id=timeline_events.achievement_id and a.record_id=timeline_events.record_id and a.deleted_at is null)));

create function private.revise_achievement(
  request_id uuid,target uuid,expected timestamptz,removing boolean,new_title text,new_description text,consent boolean
) returns boolean language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  learner uuid:=auth.uid();
  digest bytea;
  prior bytea;
  original public.achievements;
  removed_at timestamptz;
begin
  if learner is null or private.current_user_is_onboarded_learner() is not true then
    raise insufficient_privilege;
  end if;
  if consent is not true or target is null or request_id is null or expected is null or removing is null
    or (removing and (new_title is not null or new_description is not null))
    or (not removing and (coalesce(new_title,'') !~ '[^[:space:]]' or length(new_title)>500
      or new_description is null or length(new_description)>20000)) then
    raise invalid_parameter_value;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(learner::text,0));
  select a.* into original from public.achievements a join public.playbook_records r on r.id=a.record_id
    where a.id=target and r.profile_id=learner and r.status='active' and r.deleted_at is null
    for update of r,a;
  if not found then raise insufficient_privilege; end if;
  digest:=sha256(convert_to(jsonb_build_array(target,expected,removing,new_title,new_description)::text,'UTF8'));
  select fingerprint into prior from private.achievement_revision_receipts
    where actor=learner and request_key=request_id;
  if found then
    if prior<>digest then raise exception 'Conflicting retry'; end if;
    return true;
  end if;
  if original.deleted_at is not null or original.updated_at is distinct from expected then
    raise exception 'Stale achievement';
  end if;
  if removing then removed_at:=clock_timestamp(); end if;
  update public.achievements set deleted_at=removed_at,updated_by=learner,
    title=coalesce(new_title,title),description=coalesce(new_description,description)
    where id=target;
  update public.timeline_events set deleted_at=removed_at,verified=false,updated_by=learner,
    title=case when source='achievement_workflow' and not removing then new_title else title end,
    description=case when source='achievement_workflow' and not removing then new_description else description end
    where achievement_id=target and record_id=original.record_id and deleted_at is null;
  update public.evidence_packs set title=new_title || ' Evidence Pack',summary=new_description,updated_by=learner
    where not removing and achievement_id=target and deleted_at is null
      and title=original.title || ' Evidence Pack' and summary is not distinct from original.description;
  insert into private.achievement_revision_receipts(actor,request_key,fingerprint,action)
    values(learner,request_id,digest,case when removing then 'remove' else 'edit' end);
  return true;
end $$;
create function public.revise_achievement(
  request_id uuid,target uuid,expected timestamptz,removing boolean,new_title text,new_description text,consent boolean
) returns boolean language sql security invoker set search_path='' as $$
  select private.revise_achievement(request_id,target,expected,removing,new_title,new_description,consent);
$$;
revoke all on function private.revise_achievement(uuid,uuid,timestamptz,boolean,text,text,boolean),
 public.revise_achievement(uuid,uuid,timestamptz,boolean,text,text,boolean) from public,anon,authenticated;
grant execute on function private.revise_achievement(uuid,uuid,timestamptz,boolean,text,text,boolean),
 public.revise_achievement(uuid,uuid,timestamptz,boolean,text,text,boolean) to authenticated;
