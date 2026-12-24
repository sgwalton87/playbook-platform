-- A timeline owner can read their history. A public link must additionally
-- match current publication consent, even when opened by its author.
create function public.is_public_feed_story(story_id uuid, expected_author uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists(
    select 1 from public.feed_posts f
     where f.id = story_id and f.user_id = expected_author
       and f.visibility = 'public' and f.moderation_state = 'visible'
       and private.feed_public_binding_current(f.id, f.user_id)
  )
$$;
revoke all on function public.is_public_feed_story(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_public_feed_story(uuid,uuid) to anon, authenticated;

-- Batch visible IDs for open pages. The caller's RLS includes viewer blocks.
create function public.current_public_feed_ids(story_ids uuid[])
returns uuid[] language sql stable security invoker set search_path = ''
as $$
  select array(
    select f.id from public.feed_posts f
    where cardinality(story_ids) between 1 and 100 and f.id = any(story_ids)
      and f.visibility = 'public' and f.moderation_state = 'visible'
      and private.feed_public_binding_current(f.id, f.user_id)
  )
$$;
revoke all on function public.current_public_feed_ids(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.current_public_feed_ids(uuid[]) to anon, authenticated;
