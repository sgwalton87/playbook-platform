-- Withdrawal is available even when a profile has lost publishing eligibility.
-- Only a current session may inspect or withdraw its own unrevoked decision.
create function private.feed_consent_for_withdrawal(expected_owner uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select a.decision_id from private.feed_public_authority a
  where a.actor = auth.uid() and a.actor = expected_owner
    and a.revoked_at is null and private.has_active_feed_session()
$$;

create function private.withdraw_feed_consent(expected_owner uuid, expected_decision uuid)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  update private.feed_public_authority a
     set revoked_at = statement_timestamp()
   where a.actor = auth.uid() and a.actor = expected_owner
     and a.decision_id = expected_decision and a.revoked_at is null
     and private.has_active_feed_session();
  return found;
end;
$$;

create function public.feed_consent_for_withdrawal(expected_owner uuid)
returns uuid language sql stable security invoker set search_path = ''
as $$ select private.feed_consent_for_withdrawal(expected_owner) $$;
create function public.withdraw_feed_consent(expected_owner uuid, expected_decision uuid)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select private.withdraw_feed_consent(expected_owner, expected_decision) $$;

revoke all on function private.feed_consent_for_withdrawal(uuid), public.feed_consent_for_withdrawal(uuid),
  private.withdraw_feed_consent(uuid,uuid), public.withdraw_feed_consent(uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.feed_consent_for_withdrawal(uuid), public.feed_consent_for_withdrawal(uuid),
  private.withdraw_feed_consent(uuid,uuid), public.withdraw_feed_consent(uuid,uuid)
  to authenticated;

-- Owner reads include historical stories. Return only those still bound to
-- current public consent, without exposing the consent ID or another account.
create function public.my_shareable_feed_stories(story_ids uuid[])
returns uuid[] language sql stable security invoker set search_path = ''
as $$
  select array(
    select f.id from public.feed_posts f
    where cardinality(story_ids) between 1 and 50 and f.id = any(story_ids)
      and f.user_id = auth.uid() and f.visibility = 'public'
      and f.moderation_state = 'visible' and private.has_active_feed_session()
      and private.feed_public_binding_current(f.id, f.user_id)
  )
$$;
revoke all on function public.my_shareable_feed_stories(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.my_shareable_feed_stories(uuid[]) to authenticated;
