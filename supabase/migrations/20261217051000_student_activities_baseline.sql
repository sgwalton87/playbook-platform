-- Restore the existing Scholar activity source on clean databases.
-- A pre-existing relation requires schema reconciliation before applying this baseline.
create table public.student_activities (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id),
  activity_name text not null check (activity_name ~ '[^[:space:]]'),
  activity_type text,
  role_title text,
  organization text,
  description text,
  total_hours numeric check (total_hours >= 0 and total_hours < 'Infinity'::numeric),
  volunteer_hours numeric check (volunteer_hours >= 0 and volunteer_hours < 'Infinity'::numeric),
  reflection text,
  outcome text,
  verified boolean not null default false,
  start_date date,
  end_date date,
  created_at timestamptz not null default now()
);

create index student_activities_owner_id_idx on public.student_activities (student_id, id);
create index student_activities_owner_created_at_idx on public.student_activities (student_id, created_at desc);

alter table public.student_activities enable row level security;
revoke all on table public.student_activities from public, anon, authenticated;
grant select on table public.student_activities to authenticated;

create policy student_activities_owner_read on public.student_activities
  for select to authenticated
  using (
    student_id = (select auth.uid())
    and (select private.current_user_is_onboarded_learner())
  );

comment on table public.student_activities is
  'Owner-scoped Scholar activity evidence. The stable activity ID is the provenance key for Transcript, Record export, and portfolio projections.';
