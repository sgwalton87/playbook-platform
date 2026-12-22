-- Replace only the existing restricted command. Preserve its owner and grants.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc
    where oid = to_regprocedure('private.set_public_profile_visibility(boolean,text)')
      and prosecdef
      and has_function_privilege('authenticated', oid, 'EXECUTE')
      and not has_function_privilege('anon', oid, 'EXECUTE')
  ) then
    raise exception 'Review the existing private profile visibility command and grants before proceeding';
  end if;
end;
$$;

-- revoked_at is also an output parameter. Qualify the stored value on withdrawal.
create or replace function private.set_public_profile_visibility(
  requested_public boolean,
  requested_consent_version text default null
)
returns table(
  profile_visibility text,
  active_consent boolean,
  consent_version text,
  consented_at timestamptz,
  revoked_at timestamptz
)
language plpgsql
security definer
set search_path=''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;

  if not exists (
    select 1 from public.profiles p
     where p.id=actor_id
       and private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role))
         in ('scholar','scholar-athlete','transition-youth')
  ) then
    raise exception 'A learner profile is required.' using errcode='42501';
  end if;

  if requested_public then
    if requested_consent_version <> 'public-profile-v1' then
      raise exception 'Current public profile publication consent is required.' using errcode='42501';
    end if;

    insert into public.public_profile_publication_consents(
      scholar_id,consent_version,consented_at,revoked_at,updated_at
    ) values (
      actor_id,requested_consent_version,now(),null,now()
    )
    on conflict(scholar_id) do update set
      consent_version=excluded.consent_version,
      consented_at=now(),
      revoked_at=null,
      updated_at=now();

    update public.profiles
       set profile_visibility='public'
     where id=actor_id;
  else
    update public.public_profile_publication_consents as consent
       set revoked_at=now(),updated_at=now()
     where consent.scholar_id=actor_id
       and consent.revoked_at is null;

    update public.profiles
       set profile_visibility='private'
     where id=actor_id;
  end if;

  return query select * from private.get_public_profile_privacy_status();
end;
$$;
