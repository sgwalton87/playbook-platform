-- Community safety only. Existing profile flags and onboarding JSON cannot mint receipts.
create table private.onboarding_safety_events (
  sequence_id bigint generated always as identity primary key,
  receipt_id uuid not null unique default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  pathway text not null,
  policy_version text not null,
  decision text not null check (decision in ('accept','decline','context_changed')),
  recorded_at timestamptz not null default clock_timestamp()
);
create index onboarding_safety_latest on private.onboarding_safety_events(owner_id,sequence_id desc);
alter table private.onboarding_safety_events enable row level security;
revoke all on private.onboarding_safety_events from public, anon, authenticated;

-- Changing pathways and returning to the old one must not restore earlier consent.
create function private.expire_onboarding_safety() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if row(new.role,new.profile_mode,new.requested_role,new.date_of_birth,new.school,new.is_active)
    is distinct from row(old.role,old.profile_mode,old.requested_role,old.date_of_birth,old.school,old.is_active)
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
create trigger expire_onboarding_safety after update of role, profile_mode, requested_role, date_of_birth, school, is_active, onboarding_data
on public.profiles for each row execute function private.expire_onboarding_safety();

create function private.onboarding_safety_choice(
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
  if not found or p.is_active is not true or lower(trim(p.role)) in ('admin','founder')
     or expected_role is null or expected_role is distinct from
       private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role)) then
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
create function public.onboarding_safety_choice(
  expected_owner uuid, expected_role text, expected_version text, choice text, prior_receipt uuid
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.onboarding_safety_choice(expected_owner,expected_role,expected_version,choice,prior_receipt)
$$;
revoke all on function private.onboarding_safety_choice(uuid,text,text,text,uuid) from public, anon, authenticated;
revoke all on function public.onboarding_safety_choice(uuid,text,text,text,uuid) from public, anon, authenticated;
grant execute on function private.onboarding_safety_choice(uuid,text,text,text,uuid) to authenticated;
grant execute on function public.onboarding_safety_choice(uuid,text,text,text,uuid) to authenticated;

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

  select private.normalize_playbook_profile_role(
           coalesce(p.profile_mode, p.role, p.requested_role)
         )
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
