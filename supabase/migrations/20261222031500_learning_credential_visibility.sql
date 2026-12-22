-- Read-side only. No revocation command, decision authority or historical backfill.
alter table public.learning_credentials add column revoked_at timestamptz;
comment on column public.learning_credentials.revoked_at is
  'Final authorized withdrawal only. Never populate from a proposal, notice or timeout.';

create policy "Only current learning credentials" on public.learning_credentials
  as restrictive for select to authenticated using (revoked_at is null);

-- The existing owner policy and the credential policy above both apply.
create policy "Course badges require a visible credential" on public.achievement_badges
  as restrictive for select to authenticated using (
    badge_key <> 'course-complete' or exists (
      select 1 from public.learning_credentials c
      where c.user_id = achievement_badges.user_id
        and c.course_slug = achievement_badges.source_id
        and c.revoked_at is null
    )
  );
