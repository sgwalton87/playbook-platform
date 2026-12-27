-- Only the empty disposable CI fixture from database-certification.yml, in one transaction.
set local lock_timeout = '3s';
lock table public.student_activities in access exclusive mode;
do $$
begin
 if exists (select 1 from public.student_activities) then
  raise exception 'Activities changed since inspection. Reconcile before proceeding.';
 end if;
 if not exists (select 1 from pg_class where oid='public.student_activities'::regclass and relrowsecurity) then raise exception 'RLS required'; end if;
 if (select array_agg(polname::text order by polname) from pg_policy
     where polrelid='public.student_activities'::regclass)
       is distinct from array['owner_delete','owner_insert','owner_read','owner_update']
    or not exists (
      select 1 from pg_constraint
      where conrelid='public.student_activities'::regclass
        and conname='student_activities_student_id_fkey'
        and confrelid='auth.users'::regclass and contype='f' and confdeltype='c'
        and conkey=array[(select attnum from pg_attribute
          where attrelid='public.student_activities'::regclass and attname='student_id')]
        and confkey=array[(select attnum from pg_attribute
          where attrelid='auth.users'::regclass and attname='id')]
    ) then
   raise exception 'Unexpected legacy activity fixture. Reconcile before proceeding.';
 end if;
end $$;
-- Match fresh provenance ownership and canonical constraint names.
-- No second direct cascade from auth.users; predicates are unchanged.
alter table public.student_activities
 drop constraint student_activities_student_id_fkey,
 alter column student_id set not null,
 alter column created_at set not null,
 alter column activity_type drop not null,
 add constraint student_activities_student_id_fkey foreign key (student_id) references public.profiles(id),
 add constraint student_activities_activity_name_check check (activity_name ~ '[^[:space:]]'),
 add constraint student_activities_total_hours_check check (total_hours >= 0 and total_hours < 'Infinity'::numeric),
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
-- Keep only the learner-gated read policy, even if a later grant changes.
drop policy owner_delete on public.student_activities;
drop policy owner_insert on public.student_activities;
drop policy owner_update on public.student_activities;
drop policy owner_read on public.student_activities;
create policy student_activities_owner_read on public.student_activities for select to authenticated using (student_id=(select auth.uid()) and (select private.current_user_is_onboarded_learner()));
do $$
begin
 if has_any_column_privilege('authenticated','public.student_activities','INSERT, UPDATE') or has_table_privilege('authenticated','public.student_activities','DELETE') or has_any_column_privilege('anon','public.student_activities','SELECT, INSERT, UPDATE') or not has_table_privilege('authenticated','public.student_activities','SELECT') then raise exception 'Activity grants mismatch'; end if;
end $$;
