-- Require an active public profile at the row lock, including on retries.
-- Preserve invoker RLS, column grants, existing revision and receipt contracts.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc
    where oid = to_regprocedure('public.confirm_profile_changes(uuid,uuid,uuid,text,jsonb,boolean)')
      and not prosecdef
      and has_function_privilege('authenticated', oid, 'EXECUTE')
      and not has_function_privilege('anon', oid, 'EXECUTE')
  ) then
    raise exception 'Check the profile command and its grants before applying this migration';
  end if;
end $$;

create or replace function public.confirm_profile_changes(
  owner_id uuid, expected_revision uuid, retry_key uuid, editor text, patch jsonb, consent boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  current_revision uuid;
  profile_role_for_edit text;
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
  select p.editor_revision, coalesce(p.profile_mode::text,p.role::text)
    into current_revision, profile_role_for_edit
    from public.profiles p
    where p.id=owner_id and p.is_active is true
      and lower(btrim(coalesce(p.role::text,''))) not in ('admin','founder')
    for update;
  -- Keep in sync with the public registry. The private normalizer is not
  -- executable by this invoker, and no additional grants are required.
  if not found or profile_role_for_edit is null or lower(btrim(profile_role_for_edit)) not in (
    'scholar','scholar-athlete','transition-youth','family','mentor','educator',
    'high-school-counselor','coach','college-coach','college-admissions','brand-partner',
    'employer','district','athlete-abroad','other',
    'student','learner','athlete','scholar_athlete','tay','parent','guardian','teacher',
    'counselor','high-school-coach','recruiter','university','college','admissions',
    'admissions-officer','brand_partner','workforce','school_admin','athlete-abroad-enrollment',
    'international_athlete','community-partner','community_partner'
  ) or (editor='advanced' and profile_role_for_edit not in (
    'scholar','scholar-athlete','student','learner','athlete','scholar_athlete'
  )) then raise insufficient_privilege; end if;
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
