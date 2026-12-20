-- M40: dormant roster and staff sign-in guard.
-- This migration creates no app-callable RPC, seeds no people, and changes no credential.
begin;

create schema credential_governance;
revoke all on schema credential_governance from public, anon, authenticated, service_role;

create table credential_governance.staff_assignments (
  issuer_id uuid not null,
  course_slug text not null check (length(trim(course_slug)) between 1 and 160 and course_slug = trim(course_slug)),
  principal_id uuid not null,
  duty text not null check (duty in ('steward', 'reviewer', 'appeal_reviewer')),
  starts_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > starts_at),
  revoked_at timestamptz,
  primary key (issuer_id, course_slug, principal_id, duty)
);
alter table credential_governance.staff_assignments enable row level security;
revoke all on table credential_governance.staff_assignments from public, anon, authenticated, service_role;

-- For a future protected transaction only. Use authenticated gateway claims, never
-- user_metadata, a browser-supplied principal, an arbitrary SQL GUC, or a client
-- "verified_at" field. Scope arguments must come from the locked issuer/course record.
-- A valid sign-in is necessary, not sufficient: this does not approve cases or assign staff.
create function credential_governance.lock_verified_reviewer(
  p_issuer uuid,
  p_course text,
  p_duty text
) returns uuid
language plpgsql security invoker set search_path = pg_catalog as $$
declare
  claims jsonb := auth.jwt();
  actor_id uuid := auth.uid();
  token_session text := claims->>'session_id';
  auth_method jsonb;
  step_up_epoch numeric;
  token_exp numeric;
  session_end timestamptz;
  grant_starts timestamptz;
  grant_ends timestamptz;
  checked_at timestamptz;
begin
  if actor_id is null or p_issuer is null or p_course is null or
     p_duty is null or p_duty not in ('reviewer', 'appeal_reviewer') or
     claims->>'sub' is distinct from actor_id::text or
     claims->>'role' is distinct from 'authenticated' or
     claims->'is_anonymous' is distinct from 'false'::jsonb or
     claims->>'aal' is distinct from 'aal2' or
     jsonb_typeof(claims->'exp') is distinct from 'number' or
     jsonb_typeof(claims->'amr') is distinct from 'array' or
     token_session is null or token_session !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
    return null;
  end if;

  token_exp := (claims->>'exp')::numeric;
  -- Only a genuine, recent TOTP event qualifies in this draft.
  -- A token refresh or a newly minted token does not make old MFA fresh.
  for auth_method in select value from jsonb_array_elements(claims->'amr') loop
    if auth_method->>'method' = 'totp' and jsonb_typeof(auth_method->'timestamp') = 'number' then
      step_up_epoch := greatest(step_up_epoch, (auth_method->>'timestamp')::numeric);
    end if;
  end loop;
  if step_up_epoch is null then return null; end if;

  select s.not_after into session_end from auth.sessions s
  where s.id = token_session::uuid and s.user_id = actor_id for share;
  if not found then return null; end if;

  select a.starts_at, a.expires_at into grant_starts, grant_ends
  from credential_governance.staff_assignments a
  where a.issuer_id = p_issuer and a.course_slug = p_course and a.duty = p_duty
    and a.principal_id = actor_id and a.revoked_at is null
  for share;
  if not found then return null; end if;

  checked_at := clock_timestamp();
  if (session_end is not null and session_end <= checked_at) or
     checked_at < grant_starts or checked_at >= grant_ends or
     token_exp <= extract(epoch from checked_at) or
     step_up_epoch > extract(epoch from checked_at) or
     step_up_epoch <= extract(epoch from checked_at - interval '5 minutes') then
    return null;
  end if;
  return actor_id;
end;
$$;
revoke all on function credential_governance.lock_verified_reviewer(uuid,text,text)
from public, anon, authenticated, service_role;

commit;
