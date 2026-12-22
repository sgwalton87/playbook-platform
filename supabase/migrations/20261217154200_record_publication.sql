-- Record publication v1. Reviewer decisions use the governed Review Center.
-- Scholar sessions and the application service role cannot assert eligibility.
create table private.record_publication_authority (
  scholar_id uuid not null references public.profiles(id) on delete cascade,
  decision_id uuid primary key,
  valid_until timestamptz not null,
  revoked_at timestamptz
);

create unique index record_publication_authority_current
  on private.record_publication_authority (scholar_id) where revoked_at is null;

create table private.record_publication_values (
  id uuid primary key default gen_random_uuid(),
  scholar_id uuid not null references public.profiles(id) on delete cascade,
  source_id uuid not null,
  field text not null check (field in ('display_name','service_title','service_hours',
    'leadership_title','skill_label','work_title','project_title')),
  source_revision bytea not null,
  label text,
  hours numeric,
  valid_until timestamptz not null,
  revoked_at timestamptz,
  check (
    (field = 'service_hours' and label is null and hours is not null and hours >= 0 and hours < 'Infinity'::numeric)
    or
    (field <> 'service_hours' and hours is null and label is not null
      and length(label) between 1 and 120 and label = btrim(label) and label !~ '[[:cntrl:]]')
  )
);
create unique index record_publication_value_current
  on private.record_publication_values (scholar_id, source_id, field) where revoked_at is null;

create table private.record_publications (
  token uuid primary key default gen_random_uuid(),
  scholar_id uuid not null references public.profiles(id) on delete cascade,
  decision_id uuid not null,
  selection jsonb not null,
  consent_version text not null check (consent_version = 'record-public-v1'),
  confirmed_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index record_publication_one_current
  on private.record_publications (scholar_id) where revoked_at is null;

alter table private.record_publication_authority enable row level security;
alter table private.record_publication_values enable row level security;
alter table private.record_publications enable row level security;
revoke all on private.record_publication_authority, private.record_publication_values, private.record_publications
  from public, anon, authenticated, service_role;

create function private.record_publication_learner(owner_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = owner_id and p.onboarding_completed is true
      and coalesce(p.profile_mode,p.role) in ('scholar','scholar-athlete','transition-youth')
      and (u.banned_until is null or u.banned_until <= now())
  );
$$;

create function private.record_publication_source_revision(owner_id uuid, source_id uuid, field_name text)
returns bytea language plpgsql stable set search_path = '' as $$
declare
  revision jsonb;
begin
  if field_name = 'display_name' and source_id = owner_id then
    select jsonb_build_array(p.full_name,p.profile_visibility,c.consented_at) into revision
      from public.profiles p join public.public_profile_publication_consents c on c.scholar_id = p.id
      where p.id = owner_id and p.profile_visibility = 'public'
        and c.consent_version = 'public-profile-v1' and c.revoked_at is null;
  elsif field_name in ('service_title','service_hours') then
    select to_jsonb(a) into revision from public.student_activities a
      where a.id = source_id and a.student_id = owner_id and a.verified;
  elsif field_name in ('leadership_title','skill_label','work_title','project_title') then
    select to_jsonb(a) into revision from public.achievements a
      join public.playbook_records r on r.id = a.record_id
      where a.id = source_id and r.profile_id = owner_id and r.status = 'active'
        and r.deleted_at is null and a.deleted_at is null
        and case field_name
          when 'leadership_title' then a.category = 'leadership'
          when 'work_title' then a.category = 'career'
          else true
        end;
  end if;
  return sha256(convert_to(revision::text,'UTF8'));
end;
$$;

create function private.record_publication_options(owner_id uuid)
returns table (key text, field text, value jsonb)
language sql stable set search_path = '' as $$
  with sport_config as (
    select $sports${"Basketball":["Point Guard","Shooting Guard","Small Forward","Power Forward","Center","Guard","Forward","Guard-Forward","Forward-Center"],"Football":["Quarterback","Running Back","Fullback","Wide Receiver","Tight End","Offensive Lineman","Defensive End","Defensive Tackle","Linebacker","Cornerback","Safety","Kicker","Punter","Returner"],"Soccer":["Goalkeeper","Center Back","Right Back","Left Back","Defensive Midfielder","Central Midfielder","Attacking Midfielder","Right Winger","Left Winger","Striker","Forward"],"Baseball":["Pitcher","Catcher","First Base","Second Base","Third Base","Shortstop","Left Field","Center Field","Right Field","Designated Hitter","Utility"],"Softball":["Pitcher","Catcher","First Base","Second Base","Third Base","Shortstop","Left Field","Center Field","Right Field","Designated Player","Utility"],"Track & Field":[],"Swimming":[],"Volleyball":["Setter","Outside Hitter","Middle Blocker","Opposite Hitter","Libero","Defensive Specialist","Serving Specialist"],"Tennis":[],"Cross Country":[],"Wrestling":[],"Lacrosse":["Attack","Midfield","Defense","Goalkeeper","FOGO (Face-off)"],"Golf":[],"Gymnastics":[],"Cheer":[],"Dance":[]}$sports$::jsonb as labels
  )
  select 'sport', 'sport', to_jsonb(p.sport)
    from public.profiles p cross join sport_config
    where p.id = owner_id and sport_config.labels ? p.sport
  union all
  select 'position', 'position', to_jsonb(p.position)
    from public.profiles p cross join sport_config
    where p.id = owner_id and (sport_config.labels -> p.sport) ? p.position
  union all
  select v.id::text, v.field, case when v.field = 'service_hours' then to_jsonb(v.hours) else to_jsonb(v.label) end
    from private.record_publication_values v
    where v.scholar_id = owner_id and v.revoked_at is null and v.valid_until > now()
      and v.source_revision = private.record_publication_source_revision(v.scholar_id,v.source_id,v.field)
      and (v.field <> 'display_name' or exists (
        select 1 from public.profiles p join public.public_profile_publication_consents c on c.scholar_id = p.id
        where p.id = owner_id and p.profile_visibility = 'public'
          and c.consent_version = 'public-profile-v1' and c.revoked_at is null
      ))
      and (v.field <> 'service_title' or exists (
        select 1 from public.student_activities a where a.id = v.source_id and a.student_id = owner_id
      ))
      and (v.field <> 'service_hours' or exists (
        select 1 from public.student_activities a
        where a.id = v.source_id and a.student_id = owner_id and a.verified
          and a.volunteer_hours = v.hours
      ));
$$;

create function public.get_record_publication(expected_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  active_share private.record_publications%rowtype;
begin
  if actor is distinct from expected_owner or not private.record_publication_learner(actor) then
    raise exception 'Scholar authority required' using errcode = '42501';
  end if;
  select * into active_share from private.record_publications
    where scholar_id = actor and revoked_at is null;
  return jsonb_build_object(
    'eligible', exists (
      select 1 from private.record_publication_authority a
      where a.scholar_id = actor and a.revoked_at is null and a.valid_until > now()
    ),
    'fields', coalesce((
      select jsonb_agg(to_jsonb(o) order by o.field, o.key)
      from private.record_publication_options(actor) o
    ), '[]'::jsonb),
    'token', active_share.token
  );
end;
$$;

create function public.confirm_record_publication(expected_owner uuid, confirmed jsonb, consent_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  decision uuid;
  current_selection jsonb;
  current_token uuid;
begin
  if consent_version is distinct from 'record-public-v1'
    or jsonb_typeof(confirmed) is distinct from 'object' or confirmed = '{}'::jsonb
    or octet_length(confirmed::text) > 8192 then
    raise exception 'Select and confirm public Record fields' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = actor for update;
  if actor is distinct from expected_owner or not private.record_publication_learner(actor) then
    raise exception 'Scholar authority required' using errcode = '42501';
  end if;
  select a.decision_id into decision from private.record_publication_authority a
    where a.scholar_id = actor and a.revoked_at is null and a.valid_until > now() for share;
  if decision is null then
    raise exception 'Current publication authority required' using errcode = '42501';
  end if;
  select jsonb_object_agg(o.key, o.value) into current_selection
    from private.record_publication_options(actor) o where confirmed ? o.key;
  if current_selection is distinct from confirmed then
    raise exception 'Record fields changed. Preview again before publishing.' using errcode = '22023';
  end if;
  select p.token into current_token from private.record_publications p
    where p.scholar_id = actor and p.revoked_at is null and p.decision_id = decision
      and p.selection = current_selection;
  if current_token is not null then return current_token; end if;
  update private.record_publications set revoked_at = now() where scholar_id = actor and revoked_at is null;
  insert into private.record_publications(scholar_id, decision_id, selection, consent_version)
    values (actor, decision, current_selection, confirm_record_publication.consent_version)
    returning token into current_token;
  return current_token;
end;
$$;

create function public.withdraw_record_publication(expected_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is distinct from expected_owner or auth.uid() is null then
    raise exception 'Record owner required' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  update private.record_publications set revoked_at = now()
  where scholar_id = auth.uid() and revoked_at is null;
end;
$$;

create function public.read_record_publication(link_token uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('field', o.field, 'value', o.value) order by o.field, o.key)
    from private.record_publications p
    join private.record_publication_authority a on a.scholar_id = p.scholar_id and a.decision_id = p.decision_id
    cross join lateral private.record_publication_options(p.scholar_id) o
    where p.token = link_token and p.revoked_at is null
      and a.revoked_at is null and a.valid_until > now()
      and private.record_publication_learner(p.scholar_id)
      and p.selection -> o.key = o.value;
$$;

revoke all on function private.record_publication_learner(uuid), private.record_publication_options(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.get_record_publication(uuid), public.confirm_record_publication(uuid,jsonb,text),
  public.withdraw_record_publication(uuid), public.read_record_publication(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_record_publication(uuid), public.confirm_record_publication(uuid,jsonb,text),
  public.withdraw_record_publication(uuid) to authenticated;
grant execute on function public.read_record_publication(uuid) to anon, authenticated;

-- New decisions and approved values are append-only. A withdrawn decision or
-- fact cannot start serving an old receipt again.
create function private.record_publication_withdraw_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(old) - 'revoked_at') is distinct from (to_jsonb(new) - 'revoked_at')
    or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception 'Withdraw this entry and insert a new decision or reviewed value' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger record_publication_authority_withdraw_only before update on private.record_publication_authority
  for each row execute function private.record_publication_withdraw_only();
create trigger record_publication_value_withdraw_only before update on private.record_publication_values
  for each row execute function private.record_publication_withdraw_only();

-- A live source change retires an affected share even if that value later returns.
create function private.retire_record_publication_on_profile_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.record_publications p set revoked_at = now()
  where p.scholar_id = new.id and p.revoked_at is null and (
    (old.sport is distinct from new.sport and p.selection ?| array['sport','position'])
    or (old.position is distinct from new.position and p.selection ? 'position')
    or (old.profile_visibility is distinct from new.profile_visibility and exists (
      select 1 from private.record_publication_values v
      where v.scholar_id = new.id and v.field = 'display_name' and p.selection ? v.id::text
    ))
    or not private.record_publication_learner(new.id)
  );
  return new;
end;
$$;
create trigger retire_record_publication_on_profile_change
  after update of sport, position, profile_visibility, onboarding_completed, profile_mode, role on public.profiles
  for each row execute function private.retire_record_publication_on_profile_change();

create function private.retire_record_publication_on_activity_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.record_publications p set revoked_at = now()
  where p.scholar_id = old.student_id and p.revoked_at is null and exists (
    select 1 from private.record_publication_values v
    where v.scholar_id = old.student_id and v.source_id = old.id
      and v.field in ('service_hours','service_title') and p.selection ? v.id::text
  );
  return null;
end;
$$;
create trigger retire_record_publication_on_activity_delete
  after delete on public.student_activities
  for each row execute function private.retire_record_publication_on_activity_change();
create trigger retire_record_publication_on_activity_update
  after update on public.student_activities
  for each row when (old.* is distinct from new.*)
  execute function private.retire_record_publication_on_activity_change();

revoke all on function private.record_publication_withdraw_only(), private.retire_record_publication_on_profile_change(),
  private.retire_record_publication_on_activity_change() from public, anon, authenticated, service_role;

create table private.record_publication_reviews (
  id uuid primary key default gen_random_uuid(),
  scholar_id uuid references public.profiles(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  intake_reference uuid not null,
  action text not null check (action in ('verify_adult','verify_guardian','revoke_eligibility','approve_field','revoke_field')),
  affected_id uuid not null,
  reviewed_at timestamptz not null default now()
);
alter table private.record_publication_reviews enable row level security;
revoke all on private.record_publication_reviews from public, anon, authenticated, service_role;

create function public.can_review_record_publication()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.current_user_is_verification_reviewer() and exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = auth.uid() and p.is_active is true
      and (u.banned_until is null or u.banned_until <= now())
  );
$$;

create function public.review_record_publication(
  scholar uuid, review_reference uuid, review_action text, expires_at timestamptz default null,
  source uuid default null, field_name text default null, approved_label text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  receipt uuid;
  affected uuid;
  revision bytea;
  verified_hours numeric;
begin
  if public.can_review_record_publication() is distinct from true or auth.uid() = scholar then
    raise exception 'Independent active verification reviewer required' using errcode = '42501';
  end if;
  if review_reference is null or review_action is null then
    raise exception 'A completed verification case is required' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = scholar for update;
  if not found then
    raise exception 'Review target unavailable' using errcode = '22023';
  end if;
  if review_action in ('verify_adult','verify_guardian','approve_field') then
    if not private.record_publication_learner(scholar) or expires_at is null
      or expires_at <= now() or not isfinite(expires_at) then
      raise exception 'Current learner and finite future validity required' using errcode = '22023';
    end if;
  end if;

  if review_action in ('verify_adult','verify_guardian','revoke_eligibility') then
    if source is not null or field_name is not null or approved_label is not null then
      raise exception 'Eligibility review takes no field values' using errcode = '22023';
    end if;
    update private.record_publication_authority a set revoked_at = now()
      where a.scholar_id = scholar and a.revoked_at is null returning a.decision_id into affected;
    if review_action <> 'revoke_eligibility' then
      affected := gen_random_uuid();
      insert into private.record_publication_authority(scholar_id,decision_id,valid_until)
        values(scholar,affected,expires_at);
    end if;
  elsif review_action in ('approve_field','revoke_field') then
    if source is null or field_name is null or field_name not in ('display_name','service_title',
      'service_hours','leadership_title','skill_label','work_title','project_title') then
      raise exception 'Select an eligible source and field' using errcode = '22023';
    end if;
    if review_action = 'approve_field' then
      revision := private.record_publication_source_revision(scholar,source,field_name);
      if revision is null then
        raise exception 'Current approved source required' using errcode = '22023';
      end if;
      if field_name = 'service_hours' then
        if approved_label is not null then
          raise exception 'Service hours use the validated source aggregate' using errcode = '22023';
        end if;
        select a.volunteer_hours into verified_hours from public.student_activities a
          where a.id = source and a.student_id = scholar and a.verified;
        if verified_hours is null then
          raise exception 'Validated volunteer hours required' using errcode = '22023';
        end if;
      elsif approved_label is null or approved_label !~ '[^[:space:]]'
        or length(approved_label) > 120 or approved_label ~ '[[:cntrl:]@]'
        or approved_label ~* 'https?://|www\.' then
        raise exception 'A reviewed public-safe label is required' using errcode = '22023';
      elsif field_name = 'display_name' and exists (
        select 1 from public.profiles p where p.id = scholar
        and lower(btrim(p.full_name)) = lower(btrim(approved_label))
      ) then
        raise exception 'Use a designated public display name' using errcode = '22023';
      end if;
    end if;
    update private.record_publication_values v set revoked_at = now()
      where v.scholar_id = scholar and v.source_id = source and v.field = field_name and v.revoked_at is null
      returning v.id into affected;
    if review_action = 'approve_field' then
      insert into private.record_publication_values(scholar_id,source_id,field,source_revision,label,hours,valid_until)
        values(scholar,source,field_name,revision,btrim(approved_label),verified_hours,expires_at)
        returning id into affected;
    end if;
  else
    raise exception 'Unknown review action' using errcode = '22023';
  end if;

  if affected is null then
    raise exception 'There is no active decision to revoke' using errcode = '22023';
  end if;
  insert into private.record_publication_reviews(scholar_id,reviewed_by,intake_reference,action,affected_id)
    values(scholar,auth.uid(),review_reference,review_action,affected)
    returning id into receipt;
  return receipt;
end;
$$;
revoke all on function private.record_publication_source_revision(uuid,uuid,text) from public, anon, authenticated, service_role;
revoke all on function public.can_review_record_publication(),
  public.review_record_publication(uuid,uuid,text,timestamptz,uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.can_review_record_publication(),
  public.review_record_publication(uuid,uuid,text,timestamptz,uuid,text,text) to authenticated;
