-- Respect blocks in signed-in public identity reads without changing publication consent.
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
        coalesce(p.profile_visibility,'private')='public'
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

create or replace function private.get_public_network_directory(
  search_text text default null,
  result_limit integer default 100
)
returns table(
  id uuid,
  username text,
  full_name text,
  first_name text,
  last_name text,
  role text,
  avatar_url text,
  school text,
  sport text
)
language sql
stable
security definer
set search_path=''
as $$
  select
    p.id,p.username,p.full_name,p.first_name,p.last_name,
    private.normalize_playbook_profile_role(coalesce(p.profile_mode,p.role,p.requested_role)) as role,
    p.avatar_url,p.school,p.sport
  from public.profiles p
  where not private.user_block_exists(auth.uid(), p.id)
    and auth.uid() is not null
    and p.id<>auth.uid()
    and p.profile_visibility='public'
    and exists (
      select 1
      from public.public_profile_publication_consents c
      where c.scholar_id=p.id
        and c.consent_version='public-profile-v1'
        and c.revoked_at is null
    )
    and (
      nullif(trim(coalesce(search_text,'')),'') is null
      or coalesce(p.full_name,'') ilike '%'||trim(search_text)||'%'
      or coalesce(p.username,'') ilike '%'||trim(search_text)||'%'
      or coalesce(p.school,'') ilike '%'||trim(search_text)||'%'
      or coalesce(p.sport,'') ilike '%'||trim(search_text)||'%'
    )
  order by p.created_at desc nulls last,p.id
  limit least(greatest(coalesce(result_limit,100),1),100);
$$;

create or replace function private.get_network_public_profile_linkable_ids(requested_ids uuid[])
returns table(id uuid)
language sql
stable
security definer
set search_path=''
as $$
  select p.id
  from public.profiles p
  where not private.user_block_exists(auth.uid(), p.id)
    and auth.uid() is not null
    and cardinality(requested_ids) between 1 and 100
    and p.id=any(requested_ids)
    and p.profile_visibility='public'
    and exists (
      select 1
      from public.public_profile_publication_consents c
      where c.scholar_id=p.id
        and c.consent_version='public-profile-v1'
        and c.revoked_at is null
    );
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
        coalesce(p.profile_visibility,'private')='public'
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
