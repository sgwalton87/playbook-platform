-- Only answer whether the caller can read this published post. Do not expose
-- the private pairwise block predicate or a list of blocked accounts.
create function private.feed_post_visible_to_viewer(post_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.feed_posts f
     where f.id = post_id and f.visibility = 'public' and f.moderation_state = 'visible'
       and auth.uid() is not null
       and not private.user_block_exists(auth.uid(), f.user_id)
  )
$$;
revoke all on function private.feed_post_visible_to_viewer(uuid) from public, anon, authenticated;
grant execute on function private.feed_post_visible_to_viewer(uuid) to authenticated;

create policy feed_posts_account_boundary on public.feed_posts
as restrictive for select to authenticated
using (user_id = (select auth.uid()) or private.feed_post_visible_to_viewer(id));

-- Private objects have no browser download or signing policy. The media
-- handler checks post visibility with the caller's session on every request.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values
 ('story-images','story-images',false,10485760,array['image/jpeg','image/png','image/webp']),
 ('story-videos','story-videos',false,52428800,array['video/mp4','video/webm','video/quicktime']);

create policy story_assets_no_client_read on storage.objects
as restrictive for select to anon, authenticated
using (bucket_id not in ('story-images','story-videos'));
create policy story_assets_owner_insert on storage.objects for insert to authenticated
with check (bucket_id in ('story-images','story-videos')
 and name ~ ('^' || (select auth.uid())::text || '/feed/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
create policy story_assets_no_replace on storage.objects
as restrictive for update to authenticated, anon
using (bucket_id not in ('story-images','story-videos'))
with check (bucket_id not in ('story-images','story-videos'));

-- A stale composer must not upload a fresh story into a public feed folder.
-- Leave avatars and other non-story folders alone.
create policy story_assets_upload_boundary on storage.objects
as restrictive for insert to authenticated, anon
with check (
  bucket_id <> 'feed-videos'
  and not (bucket_id = 'photos' and coalesce((storage.foldername(name))[2],'') = 'feed')
  and (bucket_id not in ('story-images','story-videos')
    or (auth.uid() is not null and name ~ ('^' || auth.uid()::text || '/feed/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')))
);
