-- Preserve the owner checks and projection allowlist, even on installs without albums.
create or replace function private.resolve_portfolio_share(requested_share_id text)
returns table (
  share_id text,
  target_use text,
  expires_at timestamptz,
  packet jsonb,
  scholar jsonb,
  athlete jsonb,
  media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  share_row public.portfolio_shares%rowtype;
  profile_row public.profiles%rowtype;
  athlete_row public.athlete_profiles%rowtype;
  profile_media_count integer;
  scholar_projection jsonb;
  athlete_projection jsonb;
  media_projection jsonb;
begin
  if requested_share_id is null or length(trim(requested_share_id)) < 48 then
    return;
  end if;

  select * into share_row
    from public.portfolio_shares
   where portfolio_shares.share_id = requested_share_id
     and portfolio_shares.status = 'active'
     and not private.user_block_exists(auth.uid(), portfolio_shares.scholar_id)
     and (portfolio_shares.expires_at is null or portfolio_shares.expires_at > now())
     and portfolio_shares.target_use = 'nil';

  if not found then
    return;
  end if;

  select * into profile_row
    from public.profiles
   where id = share_row.scholar_id;

  if not found then
    return;
  end if;

  select * into athlete_row
    from public.athlete_profiles
   where scholar_id = share_row.scholar_id;

  if coalesce((share_row.packet ->> 'include_media_summary')::boolean, false)
     and to_regclass('public.album_media') is not null then
    select count(*)::integer into profile_media_count
      from public.album_media
     where user_id = share_row.scholar_id;
  end if;

  scholar_projection := jsonb_strip_nulls(jsonb_build_object(
    'displayName', coalesce(nullif(trim(profile_row.full_name), ''), nullif(trim(profile_row.username), ''), 'Scholar'),
    'bio', case when coalesce((share_row.packet ->> 'include_bio')::boolean, false) then nullif(trim(profile_row.bio), '') else null end,
    'avatarUrl', case when coalesce((share_row.packet ->> 'include_profile_media')::boolean, false) then nullif(trim(profile_row.avatar_url), '') else null end,
    'coverUrl', case when coalesce((share_row.packet ->> 'include_profile_media')::boolean, false) then nullif(trim(profile_row.cover_url), '') else null end,
    'socialLinks', case when coalesce((share_row.packet ->> 'include_social_links')::boolean, false) then jsonb_strip_nulls(jsonb_build_object(
      'instagram', nullif(trim(coalesce(profile_row.nil_instagram, profile_row.instagram)), ''),
      'tiktok', nullif(trim(coalesce(profile_row.nil_tiktok, profile_row.tiktok)), ''),
      'twitter', nullif(trim(coalesce(profile_row.nil_twitter, profile_row.twitter)), '')
    )) else null end,
    'brandInterests', case when coalesce((share_row.packet ->> 'include_brand_interests')::boolean, false) then to_jsonb(profile_row.nil_brand_interests) else null end
  ));

  athlete_projection := case
    when athlete_row.id is null then '{}'::jsonb
    else jsonb_strip_nulls(jsonb_build_object(
      'sport', case when coalesce((share_row.packet ->> 'include_athlete_profile')::boolean, false) then nullif(trim(athlete_row.sport), '') else null end,
      'position', case when coalesce((share_row.packet ->> 'include_athlete_profile')::boolean, false) then nullif(trim(athlete_row.position), '') else null end,
      'secondaryPosition', case when coalesce((share_row.packet ->> 'include_athlete_profile')::boolean, false) then nullif(trim(athlete_row.secondary_position), '') else null end,
      'graduationYear', case when coalesce((share_row.packet ->> 'include_athlete_profile')::boolean, false) then athlete_row.graduation_year else null end,
      'highlightUrl', case when coalesce((share_row.packet ->> 'include_highlight_film')::boolean, false) then nullif(trim(athlete_row.highlight_url), '') else null end
    ))
  end;

  media_projection := case
    when coalesce((share_row.packet ->> 'include_media_summary')::boolean, false)
      and profile_media_count is not null then jsonb_build_object('profileMediaCount', profile_media_count)
    else '{}'::jsonb
  end;

  return query
  select share_row.share_id, share_row.target_use, share_row.expires_at,
         share_row.packet, scholar_projection, athlete_projection, media_projection;
end;
$$;

revoke all on function private.resolve_portfolio_share(text)
  from public, anon, authenticated;
grant execute on function private.resolve_portfolio_share(text)
  to anon, authenticated;

