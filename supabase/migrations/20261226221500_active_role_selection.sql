-- Only for locked onboarding rows. Preserve historical saved role aliases
-- without expanding the inputs accepted by other authority commands.
create function private.saved_onboarding_role(value text)
returns text language sql immutable security invoker set search_path='' as $$
  select case lower(btrim(value))
    when 'college' then 'college-admissions'
    when 'university' then 'college-admissions'
    when 'athlete-abroad-enrollment' then 'athlete-abroad'
    else private.normalize_playbook_profile_role(value)
  end
$$;
revoke all on function private.saved_onboarding_role(text) from public, anon, authenticated;

create function private.active_onboarding_pathway(p public.profiles)
returns text language sql stable security invoker set search_path='' as $$
  select case when p.is_active is true and p.is_admin is false
      and p.onboarding_completed is not null
      and (p.role is null or private.saved_onboarding_role(p.role) is not null)
    then private.saved_onboarding_role(coalesce(p.profile_mode,p.role)) end
$$;
revoke all on function private.active_onboarding_pathway(public.profiles) from public, anon, authenticated;

-- Require an active public account at the same row lock that governs selection.
-- Keep the existing RPC, caller privileges and completed-pathway lock.
create or replace function private.select_playbook_role(desired_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  authenticated_user_id uuid := auth.uid();
  normalized_role text := private.normalize_playbook_profile_role(desired_role);
  saved_pathway text;
  completed boolean;
begin
  if authenticated_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if normalized_role is null then
    raise exception 'Unsupported Playbook role.' using errcode = '22023';
  end if;

  select private.active_onboarding_pathway(p), p.onboarding_completed
    into saved_pathway, completed
    from public.profiles p
   where p.id = authenticated_user_id
   for update;

  if not found then
    raise exception 'A durable Playbook profile is required before role selection.' using errcode = 'P0002';
  end if;

  if saved_pathway is null then
    raise exception 'A confirmed active public profile is required.' using errcode = '42501';
  end if;

  if completed and saved_pathway is distinct from normalized_role then
    raise exception 'Playbook role is locked after onboarding completion.' using errcode = '42501';
  end if;

  if saved_pathway is distinct from normalized_role then
    update public.profiles
       set role = normalized_role,
           profile_mode = normalized_role,
           requested_role = normalized_role,
           verification_status = 'email_confirmed',
           verification_requested_at = null,
           verification_expires_at = null,
           verified_at = null,
           verified_by = null,
           updated_at = now()
     where id = authenticated_user_id;
  end if;

  return normalized_role;
end;
$$;

revoke all on function private.select_playbook_role(text) from public, anon, authenticated;
grant execute on function private.select_playbook_role(text) to authenticated;

-- Changing pathways and returning to the old one must not restore earlier consent.
create or replace function private.expire_onboarding_safety() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if row(new.role,new.profile_mode,new.requested_role,new.date_of_birth,new.school,new.is_active,new.is_admin)
    is distinct from row(old.role,old.profile_mode,old.requested_role,old.date_of_birth,old.school,old.is_active,old.is_admin)
    or exists (
      select 1 from unnest(array['date_of_birth','organization_name','school','school_state','school_district']) as k(field)
       where nullif(btrim(new.onboarding_data->>k.field),'') is distinct from
             nullif(btrim(old.onboarding_data->>k.field),'')
    ) then
    insert into private.onboarding_safety_events(owner_id,pathway,policy_version,decision)
    select old.id, last_event.pathway, last_event.policy_version, 'context_changed'
    from (select * from private.onboarding_safety_events where owner_id=old.id
          order by sequence_id desc limit 1) last_event;
  end if;
  return new;
end;
$$;
revoke all on function private.expire_onboarding_safety() from public, anon, authenticated;
create or replace trigger expire_onboarding_safety after update of role, profile_mode, requested_role, date_of_birth, school, is_active, is_admin, onboarding_data
on public.profiles for each row execute function private.expire_onboarding_safety();

create or replace function private.onboarding_safety_choice(
  expected_owner uuid, expected_role text, expected_version text, choice text, prior_receipt uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  version_key constant text := 'playbook-safety-v2-20261028';
  p public.profiles%rowtype;
  latest private.onboarding_safety_events%rowtype;
begin
  if actor is null or actor is distinct from expected_owner or expected_version is distinct from version_key
     or choice is null or choice not in ('read','accept','decline') then
    raise exception 'Check account and safety version.' using errcode='42501';
  end if;
  select * into p from public.profiles where id=actor for update;
  if not found or expected_role is null
     or expected_role is distinct from private.active_onboarding_pathway(p) then
    raise exception 'Check active pathway.' using errcode='42501';
  end if;
  select * into latest from private.onboarding_safety_events
    where owner_id=actor order by sequence_id desc limit 1;
  if choice <> 'read' then
    if prior_receipt is distinct from latest.receipt_id then
      raise exception 'Safety choice changed. Review again.' using errcode='40001';
    end if;
    if latest.decision is distinct from choice or latest.pathway is distinct from expected_role
       or latest.policy_version is distinct from version_key then
      insert into private.onboarding_safety_events(owner_id,pathway,policy_version,decision)
        values(actor,expected_role,version_key,choice) returning * into latest;
      update public.profiles set community_safety_agreed=(choice='accept'),
        community_safety_agreed_at=case when choice='accept' then latest.recorded_at end,
        community_safety_policy_version=version_key where id=actor;
    end if;
  end if;
  return jsonb_build_object('owner',actor,'role',expected_role,'version',version_key,
    'receipt',latest.receipt_id,'at',latest.recorded_at,
    'decision',case when latest.pathway=expected_role and latest.policy_version=version_key
      and latest.decision in ('accept','decline') then latest.decision else 'review' end);
end;
$$;

-- Retain the existing completion contract and profile lock. Recheck inside the transaction.
create or replace function private.complete_playbook_onboarding(
  expected_role text,
  mark_verification_pending boolean default false
)
returns table (
  onboarding_completed_at timestamptz,
  verification_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  authenticated_user_id uuid := auth.uid();
  normalized_expected_role text := private.normalize_playbook_profile_role(expected_role);
  durable_role text;
  completed_at timestamptz := now();
begin
  if authenticated_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if normalized_expected_role is null then
    raise exception 'Unsupported Playbook role.' using errcode = '22023';
  end if;

  select private.active_onboarding_pathway(p)
    into durable_role
    from public.profiles p
   where p.id = authenticated_user_id
   for update;

  if not found then
    raise exception 'A durable Playbook profile is required.' using errcode = 'P0002';
  end if;

  if durable_role is distinct from normalized_expected_role then
    raise exception 'Authenticated profile role does not match onboarding role.' using errcode = '42501';
  end if;

  if (private.onboarding_safety_choice(authenticated_user_id, durable_role,
      'playbook-safety-v2-20261028', 'read', null)->>'decision') is distinct from 'accept' then
    raise exception 'Review current community safety terms.' using errcode='42501';
  end if;

  update public.profiles as profile
     set onboarding_completed = true,
         onboarding_completed_at = coalesce(profile.onboarding_completed_at, completed_at),
         verification_status = case
           when mark_verification_pending
             and profile.verification_status is distinct from 'approved'
           then 'pending'
           else profile.verification_status
         end,
         updated_at = now()
   where profile.id = authenticated_user_id;

  return query
    select profile.onboarding_completed_at, profile.verification_status
      from public.profiles as profile
     where profile.id = authenticated_user_id;
end;
$$;

revoke all on function private.complete_playbook_onboarding(text, boolean)
  from public, anon, authenticated;
grant execute on function private.complete_playbook_onboarding(text, boolean)
  to authenticated;
