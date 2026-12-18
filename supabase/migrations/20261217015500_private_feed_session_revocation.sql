-- GoTrue invalidates previous sessions at recovery. A signed token may still
-- reach PostgREST until it expires, so non-public Feed reads require a live session.
create function private.has_active_feed_session()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.sessions as session
    where session.id = (
      case when (auth.jwt() ->> 'session_id') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then (auth.jwt() ->> 'session_id')::uuid
      end
    )
      and session.user_id = auth.uid()
      and (session.not_after is null or session.not_after > statement_timestamp())
  );
$$;

revoke all on function private.has_active_feed_session() from public, anon, authenticated;
grant execute on function private.has_active_feed_session() to authenticated;

-- Compose with existing owner, moderator, and audience rules. The public rows
-- continue to use the existing policies for both anonymous and signed-in reads.
create policy feed_posts_require_active_private_read_session
  on public.feed_posts
  as restrictive
  for select
  to authenticated
  using (visibility = 'public' or (select private.has_active_feed_session()));
