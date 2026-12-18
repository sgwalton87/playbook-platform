-- A scoped supervised group has no social permissions until verified participants opt in.
-- Program and reviewer assignments are provisioned outside participant-facing APIs.
create table private.supervised_group_programs (
  group_id uuid primary key references public.groups(id) on delete cascade,
  jurisdiction text not null check (jurisdiction = 'US-CA'),
  policy_version text not null check (policy_version = 'M27-v1'),
  ends_at timestamptz not null
);
create table private.supervised_group_reviewers (
  group_id uuid not null references private.supervised_group_programs(group_id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  primary key (group_id,reviewer_id)
);
create table private.supervised_group_adults (
  group_id uuid not null references private.supervised_group_programs(group_id) on delete cascade,
  adult_id uuid not null references public.profiles(id) on delete cascade,
  primary key (group_id,adult_id)
);

create table private.supervised_group_age_reviews (
  case_id uuid primary key,
  group_id uuid not null references private.supervised_group_programs(group_id) on delete cascade,
  subject_id uuid not null references public.profiles(id) on delete cascade,
  reviewer_id uuid references public.profiles(id) on delete set null,
  band text not null check (band in ('under_13','minor','adult','unknown')),
  guardian_id uuid references public.profiles(id) on delete set null,
  guardian_until timestamptz,
  verified_until timestamptz not null,
  reviewed_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz
);
create unique index supervised_group_current_review
  on private.supervised_group_age_reviews(group_id,subject_id) where revoked_at is null;

create table private.supervised_group_choices (
  case_id uuid not null references private.supervised_group_age_reviews(case_id) on delete cascade,
  purpose text not null check (purpose in ('discovery','contact')),
  scholar_opted_at timestamptz,
  guardian_granted_at timestamptz,
  primary key (case_id,purpose)
);

create table private.supervised_group_choice_events (
  case_id uuid not null references private.supervised_group_age_reviews(case_id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  purpose text not null check (purpose in ('discovery','contact')),
  allowed boolean not null,
  decided_at timestamptz not null default clock_timestamp()
);
create index supervised_group_choice_events_case_idx on private.supervised_group_choice_events(case_id);
alter table private.supervised_group_choice_events enable row level security;
revoke all on private.supervised_group_choice_events from public,anon,authenticated;

alter table private.supervised_group_programs enable row level security;
alter table private.supervised_group_reviewers enable row level security;
alter table private.supervised_group_adults enable row level security;
alter table private.supervised_group_age_reviews enable row level security;
alter table private.supervised_group_choices enable row level security;
revoke all on private.supervised_group_programs, private.supervised_group_reviewers,
  private.supervised_group_adults, private.supervised_group_age_reviews, private.supervised_group_choices
  from public,anon,authenticated;

create function private.is_supervised_group_participant(p_subject uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members m
    join private.supervised_group_programs p using (group_id)
    where m.profile_id=p_subject
  ) or exists (
    select 1 from private.supervised_group_age_reviews where subject_id=p_subject
  );
$$;
revoke all on function private.is_supervised_group_participant(uuid) from public,anon,authenticated;
grant execute on function private.is_supervised_group_participant(uuid) to authenticated;

-- A pilot participant is discoverable through the scoped cohort, subject to consent.
create policy "Keep supervised identities inside scoped discovery" on public.profiles
as restrictive for select to authenticated
using (id=(select auth.uid()) or not private.is_supervised_group_participant(id));

create function private.supervised_group_deadline(p_group_id uuid, p_subject_id uuid, p_purpose text)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select least(p.ends_at,a.verified_until,c.scholar_opted_at+interval '12 months',
    case when a.band='minor' then least(a.guardian_until,c.guardian_granted_at+interval '12 months') end)
  from private.supervised_group_programs p
  join private.supervised_group_age_reviews a using (group_id)
  join private.supervised_group_choices c on c.case_id=a.case_id and c.purpose=p_purpose
  where p.group_id=p_group_id and a.subject_id=p_subject_id and a.revoked_at is null
    and c.scholar_opted_at is not null
    and exists (select 1 from public.group_members gm where gm.group_id=p_group_id and gm.profile_id=p_subject_id)
    and (
      (a.band='minor' and a.guardian_id is not null and a.guardian_until is not null and c.guardian_granted_at is not null)
      or (a.band='adult' and (
        p_purpose='discovery' or exists (
          select 1 from private.supervised_group_adults d where d.group_id=p_group_id and d.adult_id=p_subject_id
        )
      ))
    );
$$;
revoke all on function private.supervised_group_deadline(uuid,uuid,text) from public,anon,authenticated;

create function private.supervised_group_allows(p_group_id uuid, p_subject_id uuid, p_purpose text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from private.supervised_group_programs where group_id=p_group_id)
    or coalesce(private.supervised_group_deadline(p_group_id,p_subject_id,p_purpose)>statement_timestamp(),false);
$$;
revoke all on function private.supervised_group_allows(uuid,uuid,text) from public,anon,authenticated;

create function private.may_discover_group(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.supervised_group_allows(p_group_id,auth.uid(),'discovery'); $$;
revoke all on function private.may_discover_group(uuid) from public,anon,authenticated;
grant execute on function private.may_discover_group(uuid) to authenticated;

create function private.may_discover_group_member(p_group_id uuid, p_subject_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.supervised_group_allows(p_group_id,auth.uid(),'discovery')
    and private.supervised_group_allows(p_group_id,p_subject_id,'discovery')
    and (
      not exists (select 1 from private.supervised_group_programs where group_id=p_group_id)
      or not private.user_block_exists(auth.uid(),p_subject_id)
    );
$$;
revoke all on function private.may_discover_group_member(uuid,uuid) from public,anon,authenticated;
grant execute on function private.may_discover_group_member(uuid,uuid) to authenticated;

-- Restrictive policies keep the existing membership and visibility checks in force.
create policy "Supervised group discovery" on public.groups
as restrictive for select to authenticated
using (private.may_discover_group(id));
create policy "Supervised group roster discovery" on public.group_members
as restrictive for select to authenticated
using (private.may_discover_group_member(group_id,profile_id));

-- Anonymous reads use the existing row-local is_private policy. A program
-- can only be created on an already private group and cannot be made public.
create function private.require_private_supervised_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.groups where id=new.group_id and is_private is true for update
  ) then
    raise exception 'A supervised program requires a private group.' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.require_private_supervised_group() from public,anon,authenticated;
create trigger require_private_supervised_group
before insert or update of group_id on private.supervised_group_programs
for each row execute function private.require_private_supervised_group();

create function private.prevent_public_supervised_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from private.supervised_group_programs where group_id=old.id) then
    raise exception 'A supervised group cannot be made public.' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.prevent_public_supervised_group() from public,anon,authenticated;
create trigger prevent_public_supervised_group
before update of is_private on public.groups
for each row when (old.is_private is true and new.is_private is not true)
execute function private.prevent_public_supervised_group();

-- Public profile lookup and identity projections bypass table RLS by design.
-- Keep their existing publication checks and omit supervised identities for
-- everyone except the profile owner.
create or replace function private.get_public_scholar_profile(requested_username text)
returns table(
  id uuid,
  username text,
  full_name text,
  first_name text,
  last_name text,
  role text,
  avatar_url text,
  cover_url text,
  bio text,
  location text,
  city text,
  state text,
  school text,
  sport text,
  grad_year integer,
  grade text,
  gpa numeric,
  weighted_gpa text,
  unweighted_gpa text,
  academic_gpa text,
  sat_score text,
  act_score text,
  intended_major text,
  dream_school text,
  "position" text,
  height text,
  weight text,
  dominant_hand text,
  jersey_number text,
  travel_team text,
  club_team text,
  coach_name text,
  highlight_reel_url text,
  hudl text,
  youtube text,
  tiktok text,
  instagram text,
  twitter text,
  linkedin text,
  ideal_profession text,
  desired_salary_range text,
  recruiting_status text,
  desired_college_level text,
  favorite_quote text,
  xp integer,
  coin_balance integer,
  profile_visibility text
)
language sql
stable
security definer
set search_path=''
as $$
  select
    p.id,
    p.username,
    p.full_name,
    case when p.id=auth.uid() then p.first_name else null end,
    case when p.id=auth.uid() then p.last_name else null end,
    private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role)) as role,
    p.avatar_url,
    p.cover_url,
    p.bio,
    case when p.id=auth.uid() then p.location else null end,
    case when p.id=auth.uid() then p.city else null end,
    case when p.id=auth.uid() then p.state else null end,
    case when p.id=auth.uid() then p.school else null end,
    p.sport,
    case when p.id=auth.uid() then p.grad_year else null end,
    case when p.id=auth.uid() then p.grade else null end,
    case when p.id=auth.uid() then p.gpa else null end,
    case when p.id=auth.uid() then p.weighted_gpa else null end,
    case when p.id=auth.uid() then p.unweighted_gpa else null end,
    case when p.id=auth.uid() then p.academic_gpa else null end,
    case when p.id=auth.uid() then p.sat_score else null end,
    case when p.id=auth.uid() then p.act_score else null end,
    p.intended_major,
    p.dream_school,
    p.position,
    case when p.id=auth.uid() then p.height else null end,
    case when p.id=auth.uid() then p.weight else null end,
    case when p.id=auth.uid() then p.dominant_hand else null end,
    case when p.id=auth.uid() then p.jersey_number else null end,
    case when p.id=auth.uid() then p.travel_team else null end,
    case when p.id=auth.uid() then p.club_team else null end,
    case when p.id=auth.uid() then p.coach_name else null end,
    p.highlight_reel_url,
    p.hudl,
    p.youtube,
    p.tiktok,
    p.instagram,
    p.twitter,
    p.linkedin,
    case when p.id=auth.uid() then p.ideal_profession else null end,
    case when p.id=auth.uid() then p.desired_salary_range else null end,
    case when p.id=auth.uid() then p.recruiting_status else null end,
    case when p.id=auth.uid() then p.desired_college_level else null end,
    p.favorite_quote,
    case when p.id=auth.uid() then p.xp else null end,
    case when p.id=auth.uid() then p.coin_balance else null end,
    coalesce(p.profile_visibility,'private')
  from public.profiles p
  where not private.user_block_exists(auth.uid(), p.id)
    and lower(trim(p.username))=lower(trim(requested_username))
    and private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role))
      in ('scholar','scholar-athlete','transition-youth')
    and (
      p.id=auth.uid()
      or (
        not private.is_supervised_group_participant(p.id)
        and coalesce(p.profile_visibility,'private')='public'
        and exists (
          select 1 from public.public_profile_publication_consents c
           where c.scholar_id=p.id
             and c.consent_version='public-profile-v1'
             and c.revoked_at is null
        )
      )
    )
  limit 1;
$$;

create or replace function private.get_public_member_identities(requested_ids uuid[])
returns table (
  id uuid,
  username text,
  full_name text,
  first_name text,
  last_name text,
  role text,
  avatar_url text
)
language sql
stable
security definer
set search_path=''
as $$
  select
    p.id,
    p.username,
    p.full_name,
    p.first_name,
    p.last_name,
    private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role)) as role,
    p.avatar_url
  from public.profiles p
  where not private.user_block_exists(auth.uid(), p.id)
    and cardinality(requested_ids) between 1 and 100
    and p.id=any(requested_ids)
    and (
      p.id=auth.uid()
      or (
        not private.is_supervised_group_participant(p.id)
        and coalesce(p.profile_visibility,'private')='public'
        and exists (
          select 1
          from public.public_profile_publication_consents consent
          where consent.scholar_id=p.id
            and consent.consent_version='public-profile-v1'
            and consent.revoked_at is null
        )
      )
    );
$$;

create or replace function private.get_public_scholar_identities(requested_ids uuid[])
returns table (
  id uuid, username text, full_name text, first_name text, last_name text, role text, avatar_url text
)
language sql
stable
security definer
set search_path=''
as $$
  select p.id,p.username,p.full_name,p.first_name,p.last_name,
    private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role)) as role,
    p.avatar_url
  from public.profiles p
  where (p.id=auth.uid() or not private.is_supervised_group_participant(p.id))
    and cardinality(requested_ids) between 1 and 100
    and p.id=any(requested_ids)
    and private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role))
      in ('scholar','scholar-athlete','transition-youth')
    and (p.profile_visibility='public' or p.id=auth.uid());
$$;

create function private.invalidate_supervised_group(p_group_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.invalidate_group_inboxes(array(
    select gm.profile_id from public.group_members gm where gm.group_id=p_group_id
    union
    select a.guardian_id from private.supervised_group_age_reviews a
    where a.group_id=p_group_id and a.revoked_at is null and a.guardian_until>statement_timestamp()
  ));
$$;
revoke all on function private.invalidate_supervised_group(uuid) from public,anon,authenticated;

-- Invalidate the departing member and all affected viewers in one ordered
-- batch. Ordinary group membership changes retain the original scope.
create or replace function private.signal_group_inbox_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewers uuid[];
begin
  if tg_op = 'INSERT' then
    viewers := array[new.profile_id];
  elsif tg_op = 'DELETE' then
    viewers := array[old.profile_id];
  else
    viewers := array[old.profile_id,new.profile_id];
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and
      (old.group_id is distinct from new.group_id or old.profile_id is distinct from new.profile_id)) then
    if exists (select 1 from private.supervised_group_programs where group_id=old.group_id) then
      viewers := viewers || array(
        select gm.profile_id from public.group_members gm where gm.group_id=old.group_id
        union
        select a.guardian_id from private.supervised_group_age_reviews a
        where a.group_id=old.group_id and a.revoked_at is null and a.guardian_until>statement_timestamp()
      );
    end if;
  end if;
  perform private.invalidate_group_inboxes(viewers);
  return null;
end;
$$;

-- A revoked or replaced guardian may no longer be in the group's new
-- audience. Notify exactly that prior guardian to clear their old choices.
create function private.signal_previous_supervised_guardian()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.invalidate_group_inboxes(array[old.guardian_id]);
  return null;
end;
$$;
revoke all on function private.signal_previous_supervised_guardian() from public,anon,authenticated;
create trigger signal_previous_supervised_guardian
after update of revoked_at,guardian_id on private.supervised_group_age_reviews
for each row when (old.guardian_id is not null and
  (old.revoked_at is distinct from new.revoked_at or old.guardian_id is distinct from new.guardian_id))
execute function private.signal_previous_supervised_guardian();

create function public.review_supervised_group_participant(
  p_group_id uuid, p_subject_id uuid, p_case_id uuid, p_band text,
  p_verified_until timestamptz, p_guardian_id uuid default null, p_guardian_until timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  reviewer uuid := auth.uid();
  term_end timestamptz;
begin
  if reviewer is null or reviewer=p_subject_id or reviewer=p_guardian_id
    or not exists (select 1 from private.supervised_group_reviewers r
                   where r.group_id=p_group_id and r.reviewer_id=reviewer) then
    raise exception 'Assigned verifier required.' using errcode='42501';
  end if;
  select p.ends_at into term_end from private.supervised_group_programs p where p.group_id=p_group_id for update;
  if term_end is null or term_end<=statement_timestamp()
    or not exists (select 1 from public.group_members gm where gm.group_id=p_group_id and gm.profile_id=p_subject_id)
    or p_verified_until is null or p_verified_until<=statement_timestamp()
    or p_verified_until>least(term_end,statement_timestamp()+interval '12 months')
    or p_band is null or p_band not in ('under_13','minor','adult','unknown')
    or ((p_guardian_id is null) <> (p_guardian_until is null))
    or (p_guardian_id is not null and (p_band<>'minor' or p_guardian_id=p_subject_id
      or p_guardian_until<=statement_timestamp() or p_guardian_until>p_verified_until)) then
    raise exception 'Invalid scoped verification.' using errcode='22023';
  end if;

  -- A replacement case never inherits the choices attached to the prior case.
  update private.supervised_group_age_reviews set revoked_at=clock_timestamp()
  where group_id=p_group_id and subject_id=p_subject_id and revoked_at is null;
  insert into private.supervised_group_age_reviews(
    case_id,group_id,subject_id,reviewer_id,band,guardian_id,guardian_until,verified_until
  ) values (p_case_id,p_group_id,p_subject_id,reviewer,p_band,p_guardian_id,p_guardian_until,p_verified_until);
  perform private.invalidate_supervised_group(p_group_id);
end;
$$;

create function public.set_supervised_group_choice(p_case_id uuid, p_purpose text, p_allowed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  evidence private.supervised_group_age_reviews%rowtype;
  chosen_at timestamptz;
begin
  select * into evidence from private.supervised_group_age_reviews
  where case_id=p_case_id and revoked_at is null for update;
  if not found or actor is null or (actor<>evidence.subject_id and actor is distinct from evidence.guardian_id)
    or evidence.band not in ('minor','adult') then
    raise exception 'Current consent authority required.' using errcode='42501';
  end if;
  if p_purpose is null or p_purpose not in ('discovery','contact') or p_allowed is null then
    raise exception 'Invalid consent choice.' using errcode='22023';
  end if;
  if p_allowed and (evidence.verified_until<=statement_timestamp()
    or (actor=evidence.guardian_id and evidence.guardian_until<=statement_timestamp())) then
    raise exception 'Current consent authority required.' using errcode='42501';
  end if;
  chosen_at := case when p_allowed then clock_timestamp() end;
  insert into private.supervised_group_choices(case_id,purpose,scholar_opted_at,guardian_granted_at)
  values (p_case_id,p_purpose,case when actor=evidence.subject_id then chosen_at end,
    case when actor=evidence.guardian_id then chosen_at end)
  on conflict(case_id,purpose) do update
    set scholar_opted_at=case when actor=evidence.subject_id then chosen_at
                              else supervised_group_choices.scholar_opted_at end,
        guardian_granted_at=case when actor=evidence.guardian_id then chosen_at
                                 else supervised_group_choices.guardian_granted_at end;
  insert into private.supervised_group_choice_events(case_id,actor_id,purpose,allowed)
  values(p_case_id,actor,p_purpose,p_allowed);
  perform private.invalidate_supervised_group(evidence.group_id);
end;
$$;
revoke all on function public.review_supervised_group_participant(uuid,uuid,uuid,text,timestamptz,uuid,timestamptz),
  public.set_supervised_group_choice(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.review_supervised_group_participant(uuid,uuid,uuid,text,timestamptz,uuid,timestamptz),
  public.set_supervised_group_choice(uuid,text,boolean) to authenticated;

create or replace function private.pbos_user_has_active_conversation_access(
  p_conversation_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.pbos_conversations c
    left join public.support_relationships r
      on c.conversation_kind='support' and r.id=c.relationship_id
    where c.id=p_conversation_id
      and c.status='ACTIVE'
      and (
        (
          c.conversation_kind='support'
          and r.scholar_id=c.scholar_id
          and r.status='active' and r.ended_at is null
          and (r.permissions @> '["support_tasks"]'::jsonb or r.permissions @> '["messaging"]'::jsonb)
          and (
            c.scholar_id=p_user_id
            or r.supporter_id=p_user_id
            or (
              r.supporter_id is null and nullif(r.supporter_email,'') is not null
              and lower(r.supporter_email)=lower(coalesce((select auth.jwt()) ->> 'email',''))
            )
          )
        )
        or
        (
          c.conversation_kind='network'
          and p_user_id in (c.network_peer_a_id,c.network_peer_b_id)
          and not private.is_supervised_group_participant(c.network_peer_a_id)
          and not private.is_supervised_group_participant(c.network_peer_b_id)
          and exists (
            select 1 from public.user_connections uc
            where (uc.user_id=c.network_peer_a_id and uc.connected_user_id=c.network_peer_b_id)
               or (uc.user_id=c.network_peer_b_id and uc.connected_user_id=c.network_peer_a_id)
          )
        )
        or
        (
          c.conversation_kind='group'
          and private.supervised_group_allows(c.group_id,p_user_id,'contact')
          and exists (
            select 1 from public.group_members gm
            where gm.group_id=c.group_id and gm.profile_id=p_user_id
          )
        )
      )
  );
$$;

create or replace function private.ensure_group_conversation(requested_group_id uuid)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  actor_id uuid := auth.uid();
  resolved_conversation_id uuid;
begin
  if actor_id is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  if requested_group_id is null then raise exception 'Group ID is required.' using errcode='22023'; end if;
  if not exists (select 1 from public.groups g where g.id=requested_group_id) then
    raise exception 'Group not found.' using errcode='P0002';
  end if;
  if not private.supervised_group_allows(requested_group_id,actor_id,'contact') or not exists (
    select 1 from public.group_members gm
    where gm.group_id=requested_group_id and gm.profile_id=actor_id
  ) then
    raise exception 'Current group membership is required.' using errcode='42501';
  end if;

  select c.id into resolved_conversation_id
  from public.pbos_conversations c
  where c.conversation_kind='group' and c.group_id=requested_group_id;

  if resolved_conversation_id is null then
    begin
      insert into public.pbos_conversations(
        conversation_kind,relationship_id,scholar_id,network_peer_a_id,network_peer_b_id,group_id,status,created_by
      ) values ('group',null,null,null,null,requested_group_id,'ACTIVE',actor_id)
      returning id into resolved_conversation_id;
    exception when unique_violation then
      select c.id into resolved_conversation_id
      from public.pbos_conversations c
      where c.conversation_kind='group' and c.group_id=requested_group_id;
    end;
  end if;

  insert into public.pbos_conversation_participants(conversation_id,user_id,role)
  values(resolved_conversation_id,actor_id,'group_member')
  on conflict(conversation_id,user_id) do nothing;

  return resolved_conversation_id;
end;
$$;

create or replace function private.pbos_group_author_visible(
  p_conversation_id uuid,
  p_author_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1
      from public.pbos_conversations c
      where c.id=p_conversation_id
        and (
          c.conversation_kind<>'group'
          or (
            private.is_group_member(c.group_id)
            and private.supervised_group_allows(c.group_id,p_author_id,'contact')
            and not private.user_block_exists((select auth.uid()),p_author_id)
          )
        )
    );
$$;

-- Return only IDs and the viewer's own choices. Verification records remain private.
create function public.get_supervised_group_choices()
returns table(case_id uuid, group_id uuid, actor_kind text, discovery boolean, contact boolean, group_name text, can_contact boolean, authorized_until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.case_id,a.group_id,
    case when a.subject_id=auth.uid() then 'scholar' else 'guardian' end,
    coalesce(case when a.subject_id=auth.uid() then discovery.scholar_opted_at else discovery.guardian_granted_at end is not null,false),
    coalesce(case when a.subject_id=auth.uid() then contact.scholar_opted_at else contact.guardian_granted_at end is not null,false),
    case when a.subject_id=auth.uid() and private.supervised_group_allows(a.group_id,auth.uid(),'discovery') then g.name end,
    a.subject_id=auth.uid() and private.supervised_group_allows(a.group_id,auth.uid(),'discovery')
      and private.supervised_group_allows(a.group_id,auth.uid(),'contact'),
    least(a.verified_until,p.ends_at,
      case when a.guardian_id=auth.uid() then a.guardian_until end,
      case when a.subject_id=auth.uid() and private.supervised_group_allows(a.group_id,auth.uid(),'discovery')
        then private.supervised_group_deadline(a.group_id,auth.uid(),'discovery') end,
      case when a.subject_id=auth.uid() and private.supervised_group_allows(a.group_id,auth.uid(),'contact')
        then private.supervised_group_deadline(a.group_id,auth.uid(),'contact') end)
  from private.supervised_group_age_reviews a
  join private.supervised_group_programs p using (group_id)
  join public.groups g on g.id=a.group_id
  left join private.supervised_group_choices discovery on discovery.case_id=a.case_id and discovery.purpose='discovery'
  left join private.supervised_group_choices contact on contact.case_id=a.case_id and contact.purpose='contact'
  where a.revoked_at is null and a.verified_until>statement_timestamp() and p.ends_at>statement_timestamp()
    and a.band in ('adult','minor')
    and (a.subject_id=auth.uid() or (a.guardian_id=auth.uid() and a.guardian_until>statement_timestamp()));
$$;
revoke all on function public.get_supervised_group_choices() from public,anon,authenticated;
grant execute on function public.get_supervised_group_choices() to authenticated;

alter table private.supervised_group_age_reviews add column revoked_by uuid references public.profiles(id) on delete set null;
create function public.revoke_supervised_group_review(p_case_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_group uuid;
begin
  update private.supervised_group_age_reviews a
  set revoked_at=clock_timestamp(), revoked_by=auth.uid()
  where a.case_id=p_case_id and a.revoked_at is null
    and exists (select 1 from private.supervised_group_reviewers r
                where r.group_id=a.group_id and r.reviewer_id=auth.uid())
  returning group_id into target_group;
  if target_group is null then raise exception 'Assigned verifier required.' using errcode='42501'; end if;
  perform private.invalidate_supervised_group(target_group);
end;
$$;
revoke all on function public.revoke_supervised_group_review(uuid) from public,anon,authenticated;
grant execute on function public.revoke_supervised_group_review(uuid) to authenticated;

-- Expiry does not itself write a Realtime row. Bound a pilot conversation's
-- rendered snapshot by the earliest applicable eligibility deadline.
create function public.get_supervised_group_inbox_deadline(p_conversation_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case when not exists (
    select 1 from public.pbos_conversations c join private.supervised_group_programs p on p.group_id=c.group_id
    where c.id=p_conversation_id
  ) then null else coalesce((
    select least(
      private.supervised_group_deadline(c.group_id,auth.uid(),'discovery'),
      min(private.supervised_group_deadline(c.group_id,m.profile_id,'contact'))
        filter (where private.supervised_group_allows(c.group_id,m.profile_id,'contact')
                  and not private.user_block_exists(auth.uid(),m.profile_id))
    )
    from public.pbos_conversations c
    join public.group_members m on m.group_id=c.group_id
    where c.id=p_conversation_id
      and private.pbos_user_has_active_conversation_access(c.id,auth.uid())
      and private.supervised_group_allows(c.group_id,auth.uid(),'discovery')
    group by c.group_id
  ), '-infinity'::timestamptz) end;
$$;
revoke all on function public.get_supervised_group_inbox_deadline(uuid) from public,anon,authenticated;
grant execute on function public.get_supervised_group_inbox_deadline(uuid) to authenticated;

create or replace function private.get_network_suggested_users(result_limit integer default 12)
returns table(
  id uuid,
  username text,
  full_name text,
  first_name text,
  last_name text,
  role text,
  avatar_url text,
  school text,
  sport text,
  mutual_count bigint
)
language sql
stable
security definer
set search_path=''
as $$
  with actor as (
    select auth.uid() as id
  ), actor_edges as (
    select c.connected_user_id
    from public.user_connections c
    cross join actor a
    where c.user_id=a.id
  ), eligible as (
    select p.*
    from public.profiles p
    cross join actor a
    where a.id is not null
      and p.id<>a.id
      and not private.is_supervised_group_participant(a.id)
      and not private.is_supervised_group_participant(p.id)
      and not private.user_block_exists(a.id,p.id)
      and p.profile_visibility='public'
      and exists (
        select 1
        from public.public_profile_publication_consents consent
        where consent.scholar_id=p.id
          and consent.consent_version='public-profile-v1'
          and consent.revoked_at is null
      )
      and not exists (
        select 1
        from public.user_connections c
        where (c.user_id=a.id and c.connected_user_id=p.id)
           or (c.user_id=p.id and c.connected_user_id=a.id)
      )
      and not exists (
        select 1
        from public.connection_requests r
        where r.status='pending'
          and ((r.requester_id=a.id and r.recipient_id=p.id)
            or (r.requester_id=p.id and r.recipient_id=a.id))
      )
  ), ranked as (
    select
      p.id,
      p.username,
      p.full_name,
      p.first_name,
      p.last_name,
      private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role)) as role,
      p.avatar_url,
      p.school,
      p.sport,
      count(distinct target_edge.connected_user_id)::bigint as mutual_count
    from eligible p
    join public.user_connections target_edge
      on target_edge.user_id=p.id
     and target_edge.connected_user_id in (select connected_user_id from actor_edges)
    group by p.id,p.username,p.full_name,p.first_name,p.last_name,p.profile_mode,p.role,p.requested_role,p.avatar_url,p.school,p.sport
  )
  select r.id,r.username,r.full_name,r.first_name,r.last_name,r.role,r.avatar_url,r.school,r.sport,r.mutual_count
  from ranked r
  where r.mutual_count>0
  order by r.mutual_count desc,
    lower(coalesce(r.full_name,r.username,'')) asc,
    r.id asc
  limit least(greatest(coalesce(result_limit,12),1),24);
$$;


create or replace function private.send_connection_request(
  requested_recipient_id uuid,
  requested_message text default null
)
returns table(request_id uuid,request_status text)
language plpgsql
security definer
set search_path=''
as $$
declare
  actor_id uuid := auth.uid();
  existing public.connection_requests%rowtype;
  saved public.connection_requests%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if requested_recipient_id is null or requested_recipient_id = actor_id then
    raise exception 'A different recipient is required.' using errcode='22023';
  end if;
  if private.user_block_exists(actor_id,requested_recipient_id)
    or private.is_supervised_group_participant(actor_id)
    or private.is_supervised_group_participant(requested_recipient_id) then
    raise exception 'Recipient is not available for Network discovery.' using errcode='42501';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id=requested_recipient_id
      and p.profile_visibility='public'
      and exists (
        select 1
        from public.public_profile_publication_consents c
        where c.scholar_id=p.id
          and c.consent_version='public-profile-v1'
          and c.revoked_at is null
      )
  ) then
    raise exception 'Recipient is not available for Network discovery.' using errcode='42501';
  end if;
  if exists (
    select 1 from public.user_connections c
    where (c.user_id=actor_id and c.connected_user_id=requested_recipient_id)
       or (c.user_id=requested_recipient_id and c.connected_user_id=actor_id)
  ) then
    raise exception 'You are already connected.' using errcode='23505';
  end if;
  if exists (
    select 1 from public.connection_requests r
    where r.requester_id=requested_recipient_id
      and r.recipient_id=actor_id
      and r.status='pending'
  ) then
    raise exception 'This person already sent you a connection request. Respond to the incoming request instead.' using errcode='23505';
  end if;

  select * into existing
  from public.connection_requests r
  where r.requester_id=actor_id and r.recipient_id=requested_recipient_id
  for update;

  if existing.id is not null then
    if existing.status='pending' then
      return query select existing.id,existing.status;
      return;
    end if;
    if existing.status='accepted' then
      raise exception 'This request is already accepted.' using errcode='23505';
    end if;
    update public.connection_requests
       set status='pending',
           message=nullif(left(trim(coalesce(requested_message,'')),1000),''),
           created_at=now(),
           responded_at=null
     where id=existing.id
     returning * into saved;
  else
    insert into public.connection_requests(requester_id,recipient_id,status,message,created_at,responded_at)
    values(actor_id,requested_recipient_id,'pending',nullif(left(trim(coalesce(requested_message,'')),1000),''),now(),null)
    returning * into saved;
  end if;

  return query select saved.id,saved.status;
end;
$$;

create or replace function private.respond_to_connection_request(
  requested_request_id uuid,
  requested_decision text
)
returns table(request_id uuid,request_status text)
language plpgsql
security definer
set search_path=''
as $$
declare
  actor_id uuid := auth.uid();
  target public.connection_requests%rowtype;
  normalized_decision text := lower(trim(coalesce(requested_decision,'')));
begin
  if actor_id is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if normalized_decision not in ('accepted','declined') then
    raise exception 'Decision must be accepted or declined.' using errcode='22023';
  end if;

  select * into target
  from public.connection_requests r
  where r.id=requested_request_id
  for update;

  if target.id is null then
    raise exception 'Connection request not found.' using errcode='P0002';
  end if;
  if target.recipient_id <> actor_id then
    raise exception 'Only the recipient may respond to this request.' using errcode='42501';
  end if;
  if target.status <> 'pending' then
    raise exception 'Only a pending request may be answered.' using errcode='22023';
  end if;

  if normalized_decision='accepted' and (
    private.user_block_exists(actor_id,target.requester_id)
    or private.is_supervised_group_participant(actor_id)
    or private.is_supervised_group_participant(target.requester_id)
  ) then
    raise exception 'This connection request can no longer be accepted.' using errcode='42501';
  end if;

  update public.connection_requests
     set status=normalized_decision,
         responded_at=now()
   where id=target.id;

  if normalized_decision='accepted' then
    insert into public.user_connections(user_id,connected_user_id,created_at)
    values(target.requester_id,target.recipient_id,now())
    on conflict(user_id,connected_user_id) do nothing;

    insert into public.user_connections(user_id,connected_user_id,created_at)
    values(target.recipient_id,target.requester_id,now())
    on conflict(user_id,connected_user_id) do nothing;
  end if;

  return query select target.id,normalized_decision;
end;
$$;


create function private.signal_supervised_group_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op='DELETE' then
    perform private.invalidate_supervised_group(old.group_id);
  else
    perform private.invalidate_supervised_group(new.group_id);
  end if;
  return null;
end;
$$;
revoke all on function private.signal_supervised_group_scope() from public,anon,authenticated;
create trigger signal_supervised_group_term after insert or update or delete on private.supervised_group_programs
for each row execute function private.signal_supervised_group_scope();
create trigger signal_supervised_group_supervisor after insert or delete on private.supervised_group_adults
for each row execute function private.signal_supervised_group_scope();

-- A delivery check might not run during a consent interruption. Preserve
-- the denial after regrant using the existing withdrawal and review history.
create or replace function private.can_deliver_group_notice(
  p_owner uuid, p_event_key text, p_event_type text, p_payload jsonb, p_queued_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_event_type <> 'message' or coalesce(p_payload->>'href','') not like '/messages?group=%'
      then true
    else exists (
      select 1
      from public.pbos_messages m
      join public.pbos_conversations c on c.id=m.conversation_id
      where m.id = case
          when p_event_key ~ '^message:[[:xdigit:]]{8}(-[[:xdigit:]]{4}){3}-[[:xdigit:]]{12}$'
          then substring(p_event_key from 9)::uuid
        end
        and c.conversation_kind='group'
        and m.delivery_state='DELIVERED'
        and m.sender_id<>p_owner
        and private.pbos_user_has_active_conversation_access(c.id,p_owner)
        and private.pbos_user_has_active_conversation_access(c.id,m.sender_id)
        and not private.user_block_exists(m.sender_id,p_owner)
        and not exists (
          select 1 from private.supervised_group_age_reviews a
          where a.group_id=c.group_id and a.subject_id in (p_owner,m.sender_id)
            and (
              a.revoked_at>=p_queued_at
              or exists (
                select 1 from private.supervised_group_choice_events e
                where e.case_id=a.case_id and e.purpose='contact'
                  and not e.allowed and e.decided_at>=p_queued_at
              )
            )
        )
        and not exists (
          select 1 from private.group_message_block_intervals i
          where ((i.blocker_id=m.sender_id and i.blocked_user_id=p_owner)
              or (i.blocked_user_id=m.sender_id and i.blocker_id=p_owner))
            and (
              i.ended_at>=p_queued_at
              or coalesce(m.group_recorded_at,m.created_at) between i.started_at and i.ended_at
            )
        )
    )
  end;
$$;
