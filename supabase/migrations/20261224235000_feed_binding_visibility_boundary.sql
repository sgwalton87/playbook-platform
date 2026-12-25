-- A public binding is evidence of current publication only, not an oracle for
-- moderated, deleted, private or mismatched-author posts. Keep the existing
-- boolean-only interface and narrow grants; no new caller or authority.
create or replace function private.feed_public_binding_current(story uuid, author_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(
    select 1 from private.feed_public_bindings b
    join public.feed_posts f on f.id=b.post_id
    where b.post_id=story and f.user_id=author_id
      and f.visibility='public' and f.moderation_state='visible'
      and b.decision_id=private.current_feed_public_decision(author_id)
  )
$$;
revoke all on function private.feed_public_binding_current(uuid,uuid) from public, service_role;
grant execute on function private.feed_public_binding_current(uuid,uuid) to anon, authenticated;

-- An owner may still see their own withdrawn or hidden post for transparency.
-- That owner-only projection is not a current public link authorization.
alter policy feed_post_shares_insert_owner_public_post on public.feed_post_shares
with check (
  user_id=(select auth.uid())
  and exists (
    select 1 from public.feed_posts fp
    where fp.id=feed_post_shares.post_id and fp.visibility='public'
      and private.feed_public_binding_current(fp.id,fp.user_id)
  )
);
