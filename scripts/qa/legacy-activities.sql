set local lock_timeout = '3s';
lock table public.student_activities in access exclusive mode;
do $$
begin
 if exists (select 1 from public.student_activities) then
  raise exception 'Activities changed since inspection. Reconcile before proceeding.';
 end if;
 if not exists (select 1 from pg_class where oid='public.student_activities'::regclass and relrowsecurity) then raise exception 'RLS required'; end if;
end $$;
alter table public.student_activities
 alter column student_id set not null,
 alter column created_at set not null,
 alter column activity_type drop not null,
 add constraint student_activity_owner_profile foreign key (student_id) references public.profiles(id),
 add constraint student_activity_name_required check (activity_name ~ '[^[:space:]]'),
 add constraint student_total_hours_valid check (total_hours >= 0 and total_hours < 'Infinity'::numeric),
 add column volunteer_hours numeric check (volunteer_hours >= 0 and volunteer_hours < 'Infinity'::numeric),
 add column reflection text,
 add column outcome text,
 add column verified boolean not null default false,
 add column start_date date,
 add column end_date date;
create index student_activities_owner_id_idx on public.student_activities(student_id,id);
create index student_activities_owner_created_at_idx on public.student_activities(student_id,created_at desc);
revoke all on table public.student_activities from public,anon,authenticated;
grant select on table public.student_activities to authenticated;
create policy student_activities_learner_boundary on public.student_activities as restrictive for select to authenticated using (student_id=(select auth.uid()) and (select private.current_user_is_onboarded_learner()));
do $$
begin
 if has_any_column_privilege('authenticated','public.student_activities','INSERT, UPDATE') or has_table_privilege('authenticated','public.student_activities','DELETE') or has_any_column_privilege('anon','public.student_activities','SELECT, INSERT, UPDATE') or not has_table_privilege('authenticated','public.student_activities','SELECT') then raise exception 'Activity grants mismatch'; end if;
end $$;
