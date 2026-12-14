-- Existing profiles start at a null revision. No backfill and no changes to existing profile grants.
alter table public.profiles add column editor_revision uuid;
create function private.bump_editor_revision() returns trigger language plpgsql set search_path='' as $$
begin
  if (to_jsonb(new) - array['last_seen','updated_at','avatar_url','editor_revision'])
    is distinct from (to_jsonb(old) - array['last_seen','updated_at','avatar_url','editor_revision']) then
    new.editor_revision:=gen_random_uuid();
  else
    new.editor_revision:=old.editor_revision;
  end if;
  return new;
end $$;
revoke all on function private.bump_editor_revision() from public,anon,authenticated;
create trigger profile_editor_revision before update on public.profiles
  for each row execute function private.bump_editor_revision();

create table private.profile_edit_receipts (
  actor uuid references public.profiles(id) on delete cascade,
  request_id uuid,
  fingerprint bytea not null,
  revision uuid,
  source text not null check(source in ('role','advanced')),
  consent_at timestamptz not null default clock_timestamp(),
  primary key(actor,request_id)
);
alter table private.profile_edit_receipts enable row level security;
revoke all on private.profile_edit_receipts from public,anon,authenticated;
grant select, insert on private.profile_edit_receipts to authenticated;
create policy own_profile_receipts on private.profile_edit_receipts for select to authenticated using(actor=auth.uid());
create policy insert_own_profile_receipts on private.profile_edit_receipts for insert to authenticated with check(actor=auth.uid());

-- Invoker keeps the existing profile owner policies and column grants in force.
create function public.confirm_profile_changes(
  owner_id uuid, expected_revision uuid, retry_key uuid, editor text, patch jsonb, consent boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  current_revision uuid;
  current_role text;
  prior private.profile_edit_receipts;
  digest bytea;
  field text;
  assignments text:='';
  supported constant text[]:=array[
    'onboarding_data','first_name','last_name','full_name','bio','gender','date_of_birth','favorite_quote',
    'school','grade','school_district','grad_year','weighted_gpa','unweighted_gpa','city','zip_code',
    'english_language_learner','dream_school','sat_score','act_score','intended_major',
    'college_list_2','college_list_3','college_list_4','college_list_5','college_list_6','college_list_7',
    'college_list_8','college_list_9','college_list_10','sport','position','height','weight','jersey_number',
    'team_level','travel_team','coach_name','coach_email','highlight_reel_url','recruiting_status',
    'desired_college_level','athlete_email','camps_attended','nil_instagram','nil_tiktok','nil_twitter',
    'nil_follower_range','nil_brand_interests','nil_worked_with_brands','nil_deal_types','instagram',
    'tiktok','twitter','hudl','youtube','pillars','household_income','first_generation','free_reduced_lunch',
    'migrant_student','foster_youth','unhoused','has_iep'
  ];
begin
  if owner_id is null or owner_id is distinct from auth.uid() then raise insufficient_privilege; end if;
  if consent is not true or retry_key is null or editor is null or editor not in ('role','advanced')
    or jsonb_typeof(patch) is distinct from 'object'
    or jsonb_typeof(patch->'onboarding_data') is distinct from 'object'
    or octet_length(patch::text)>524288 then raise invalid_parameter_value; end if;
  for field in select jsonb_object_keys(patch) loop
    if not (field=any(supported)) then raise invalid_parameter_value; end if;
    assignments:=concat_ws(',',nullif(assignments,''),format('%I = proposed.%I',field,field));
  end loop;
  select editor_revision,coalesce(nullif(profile_mode::text,''),role::text) into current_revision,current_role
    from public.profiles where id=owner_id for update;
  if not found or current_role is null or (editor='advanced' and current_role not in ('scholar','scholar-athlete','student','learner','athlete','scholar_athlete'))
    then raise insufficient_privilege; end if;
  digest:=sha256(convert_to(jsonb_build_array(expected_revision,editor,patch)::text,'UTF8'));
  select * into prior from private.profile_edit_receipts where actor=owner_id and request_id=retry_key;
  if found then
    if prior.fingerprint<>digest or prior.revision is distinct from current_revision then raise exception 'Conflicting retry'; end if;
    return jsonb_build_object('revision',prior.revision,'saved',true);
  end if;
  if current_revision is distinct from expected_revision then raise exception 'Profile changed'; end if;
  execute format('update public.profiles p set %s from jsonb_populate_record(null::public.profiles,$1) proposed
    where p.id=$2 returning p.editor_revision',assignments)
    into strict current_revision using patch,owner_id;
  insert into private.profile_edit_receipts(actor,request_id,fingerprint,revision,source)
    values(owner_id,retry_key,digest,current_revision,editor);
  return jsonb_build_object('revision',current_revision,'saved',true);
end $$;
revoke all on function public.confirm_profile_changes(uuid,uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.confirm_profile_changes(uuid,uuid,uuid,text,jsonb,boolean) to authenticated;
