-- Additional write conditions only. No new posting, moderation or read grants.
create function private.feed_writer_active()
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.has_active_feed_session() is true
    and private.current_user_is_onboarded_learner() is true
    and exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.is_active is true
  );
$$;
revoke all on function private.feed_writer_active() from public, anon, authenticated;
grant execute on function private.feed_writer_active() to authenticated;

create policy feed_posts_require_writer_session on public.feed_posts
as restrictive for insert to authenticated
with check (user_id = (select auth.uid()) and (select private.feed_writer_active()));

-- Check again at the storage boundary, even if the app never creates a post.
-- Do not change authorization for avatars or other unrelated buckets.
create policy story_assets_require_writer_session on storage.objects
as restrictive for insert to authenticated
with check (
  bucket_id not in ('story-images', 'story-videos')
  or (select private.feed_writer_active())
);
create policy story_assets_no_anonymous_insert on storage.objects
as restrictive for insert to anon
with check (bucket_id not in ('story-images', 'story-videos'));
