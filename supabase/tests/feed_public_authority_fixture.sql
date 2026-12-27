-- Included only inside a rolled-back database certification transaction.
-- Explicit privileged fixture setup, not an application RPC or client grant.
create function pg_temp.prepare_verified_feed_actor(person uuid, session_key uuid default null)
returns void language plpgsql security invoker set search_path = ''
as $$
declare sid uuid := coalesce(session_key,md5(person::text)::uuid);
begin
  update public.profiles set role='scholar',profile_mode='scholar',
    onboarding_completed=true,is_active=true where id=person;
  if not found then raise exception 'Missing synthetic feed profile'; end if;
  insert into auth.sessions(id,user_id) values(sid,person) on conflict(id) do nothing;
  insert into private.feed_public_authority(decision_id,actor,actor_role,age_band,verified_at,
    public_scope_verified_at,public_consent_at,valid_until)
  values(gen_random_uuid(),person,'scholar','adult',statement_timestamp()-interval '1 hour',
    statement_timestamp()-interval '1 hour',statement_timestamp()-interval '1 hour',
    statement_timestamp()+interval '1 hour');
  perform set_config('request.jwt.claim.sub',person::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',person,'role','authenticated','session_id',sid)::text,true);
end $$;
