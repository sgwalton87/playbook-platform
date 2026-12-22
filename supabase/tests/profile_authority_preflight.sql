\set ON_ERROR_STOP on
begin;

do $$
declare
  verification_default text;
  wrapper_definer boolean;
  private_definer_count integer;
  private_search_path_count integer;
  unsafe_column_grants integer;
  safe_update_grants integer;
  broad_profile_insert_policies integer;
  owner_update_policies integer;
begin
  select pg_get_expr(d.adbin, d.adrelid)
    into verification_default
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
   where n.nspname = 'public'
     and c.relname = 'profiles'
     and a.attname = 'verification_status'
     and a.attnum > 0
     and not a.attisdropped;

  if verification_default is null or verification_default not like '%email_pending%' then
    raise exception 'profiles.verification_status must default fail-closed to email_pending, got %', verification_default;
  end if;

  if has_table_privilege('authenticated', 'public.profiles', 'UPDATE') then
    raise exception 'authenticated must not retain table-level UPDATE on public.profiles';
  end if;
  if has_table_privilege('authenticated', 'public.profiles', 'INSERT') then
    raise exception 'authenticated must not retain table-level INSERT on public.profiles';
  end if;
  if has_table_privilege('authenticated', 'public.profiles', 'DELETE') then
    raise exception 'authenticated must not retain DELETE on public.profiles';
  end if;

  select count(*)
    into unsafe_column_grants
    from information_schema.column_privileges
   where table_schema = 'public'
     and table_name = 'profiles'
     and grantee = 'authenticated'
     and privilege_type in ('INSERT', 'UPDATE')
     and column_name in (
       'role','profile_mode','requested_role','verification_status',
       'verification_requested_at','verification_expires_at','verified_at','verified_by',
       'onboarding_complete','onboarding_completed','onboarding_completed_at','onboarded',
       'is_admin','coin_balance','xp','level','streak','badges'
     );
  if unsafe_column_grants <> 0 then
    raise exception 'authenticated has % unsafe authority-column grants on profiles', unsafe_column_grants;
  end if;

  select count(*)
    into safe_update_grants
    from information_schema.column_privileges
   where table_schema = 'public'
     and table_name = 'profiles'
     and grantee = 'authenticated'
     and privilege_type = 'UPDATE'
     and column_name in ('full_name','username','bio','onboarding_data','community_safety_agreed');
  if safe_update_grants <> 5 then
    raise exception 'expected safe authenticated profile UPDATE grants, found %/5', safe_update_grants;
  end if;

  select count(*)
    into broad_profile_insert_policies
    from pg_policies
   where schemaname = 'public'
     and tablename = 'profiles'
     and cmd = 'INSERT'
     and policyname = 'Users insert own profile';
  if broad_profile_insert_policies <> 0 then
    raise exception 'broad Users insert own profile policy must be absent';
  end if;

  select count(*)
    into owner_update_policies
    from pg_policies
   where schemaname = 'public'
     and tablename = 'profiles'
     and cmd = 'UPDATE'
     and policyname = 'Users update own profile'
     and 'authenticated' = any(roles)
     and qual like '%auth.uid()%'
     and with_check like '%auth.uid()%';
  if owner_update_policies <> 1 then
    raise exception 'profiles owner UPDATE policy must be authenticated and have USING + WITH CHECK';
  end if;

  select p.prosecdef
    into wrapper_definer
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'complete_playbook_onboarding'
     and pg_get_function_identity_arguments(p.oid) = 'expected_role text, mark_verification_pending boolean';
  if wrapper_definer is null or wrapper_definer then
    raise exception 'public complete_playbook_onboarding wrapper must exist and be SECURITY INVOKER';
  end if;

  select count(*)
    into private_definer_count
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private'
     and p.proname in ('initialize_playbook_profile','select_playbook_role','complete_playbook_onboarding')
     and p.prosecdef;
  if private_definer_count <> 3 then
    raise exception 'expected three private SECURITY DEFINER profile authority functions, found %', private_definer_count;
  end if;

  select count(*)
    into private_search_path_count
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private'
     and p.proname in ('initialize_playbook_profile','select_playbook_role','complete_playbook_onboarding')
     and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%';
  if private_search_path_count <> 3 then
    raise exception 'all private profile authority functions must set an explicit empty search_path';
  end if;
end $$;

-- Canonical Scholar journey tables retain one owner-only ALL policy each, with identical
-- USING/WITH CHECK ownership semantics and statement-cached auth.uid() evaluation.
with expected(tablename,policyname,owner_column) as (
  values
    ('scholar_profiles','scholar-profile-own','id'),
    ('scholar_goals','scholar-goals-own','scholar_id'),
    ('scholar_milestones','scholar-milestones-own','scholar_id'),
    ('scholar_dashboard_projections','scholar-dashboard-own','scholar_id'),
    ('academic_journey_evidence','academic-evidence-own','owner_id'),
    ('pbos_opportunity_recommendations','pbos-opportunities-own','owner_id')
), target as (
  select e.*, p.cmd, p.roles, p.qual, p.with_check
  from expected e
  join pg_policies p
    on p.schemaname='public'
   and p.tablename=e.tablename
   and p.policyname=e.policyname
)
select count(*)=6
   and bool_and(cmd='ALL')
   and bool_and(qual ilike '%select auth.uid()%')
   and bool_and(with_check ilike '%select auth.uid()%')
   and bool_and(qual ilike '%' || owner_column || '%')
   and bool_and(with_check ilike '%' || owner_column || '%')
as scholar_core_owner_policies_cached
from target \gset
\if :scholar_core_owner_policies_cached \else \echo 'canonical Scholar owner policies must remain symmetric and statement-cached'
DO $$ BEGIN RAISE EXCEPTION 'Certification assertion failed; see diagnostic above.'; END $$;
 \endif

-- Direct owner/creator legacy and planning policies are optimized only when present.
-- Preserve each known historical/current policy shape; canonical College planning uses CRUD policies,
-- playbook_records remains symmetric USING/WITH CHECK, and onboarding_options remains INSERT-only.
do $$
begin
 if to_regclass('public.onboarding_options') is not null and not exists(select 1 from pg_policies where schemaname='public' and tablename='onboarding_options' and policyname in ('Users add options','Authenticated users can add options') and cmd='INSERT') then raise exception 'Onboarding options lost its creator INSERT contract'; end if;
 if to_regclass('public.ag_progress') is not null and not (
   exists(select 1 from pg_policies where schemaname='public' and tablename='ag_progress' and policyname='Users manage own ag_progress' and cmd='ALL')
   or (exists(select 1 from pg_policies where schemaname='public' and tablename='ag_progress' and policyname='Students can view own ag progress' and cmd='SELECT')
      and exists(select 1 from pg_policies where schemaname='public' and tablename='ag_progress' and policyname='Students can update own ag progress' and cmd='ALL'))
 ) then raise exception 'A-G progress lost its known owner policy contract'; end if;
end;
$$;
with expected(tablename,policyname,cmd,owner_column,requires_check) as (
  values
    ('ag_progress','Users manage own ag_progress','ALL','user_id',false),
    ('ag_progress','Students can view own ag progress','SELECT','user_id',false),
    ('ag_progress','Students can update own ag progress','ALL','user_id',true),
    ('college_list','Scholars read own college list','SELECT','user_id',false),
    ('college_list','Scholars create own college list','INSERT','user_id',true),
    ('college_list','Scholars update own college list','UPDATE','user_id',true),
    ('college_list','Scholars delete own college list','DELETE','user_id',false),
    ('deadlines','Users manage own deadlines','ALL','user_id',false),
    ('playbook_records','Users can manage own playbook records','ALL','profile_id',true),
    ('onboarding_options','Users add options','INSERT','created_by',true),
    ('onboarding_options','Authenticated users can add options','INSERT','created_by',true)
), existing_expected as (
  select e.*
  from expected e
  where to_regclass('public.' || e.tablename) is not null
    and (e.tablename<>'onboarding_options' or exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=e.tablename and p.policyname=e.policyname and p.cmd=e.cmd))
    and (e.tablename<>'ag_progress' or exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=e.tablename and p.policyname=e.policyname and p.cmd=e.cmd))
), target as (
  select e.*, p.roles, p.qual, p.with_check
  from existing_expected e
  join pg_policies p
    on p.schemaname='public'
   and p.tablename=e.tablename
   and p.policyname=e.policyname
   and p.cmd=e.cmd
)
select (select count(*) from target) = (select count(*) from existing_expected)
   and coalesce(bool_and((coalesce(qual,'') || ' ' || coalesce(with_check,'')) ilike '%select auth.uid()%'),true)
   and coalesce(bool_and((coalesce(qual,'') || ' ' || coalesce(with_check,'')) ilike '%' || owner_column || '%'),true)
   and coalesce(bool_and(case
       when tablename='deadlines' or policyname='Users manage own ag_progress' then with_check is null
       when tablename='ag_progress' and cmd='SELECT' then qual is not null and with_check is null
       when tablename='ag_progress' and cmd='ALL' then qual is not null and with_check is not null
       when tablename='college_list' and cmd in ('SELECT','DELETE') then qual is not null and with_check is null
       when tablename='college_list' and cmd='INSERT' then qual is null and with_check is not null
       when tablename='college_list' and cmd='UPDATE' then qual is not null and with_check is not null
       when tablename='playbook_records' then qual is not null and with_check is not null
       when tablename='onboarding_options' then qual is null and with_check is not null
       else false end),true)
as direct_owner_policy_shapes_cached
from target \gset
\if :direct_owner_policy_shapes_cached \else \echo 'direct owner policies must preserve historical shape and use statement-cached auth.uid()'
DO $$ BEGIN RAISE EXCEPTION 'Certification assertion failed; see diagnostic above.'; END $$;
 \endif

\if :{?HOST}
select :'HOST' = '127.0.0.1' as local_profile_fixture \gset
\if :local_profile_fixture
set local test.local_profile_preflight = 'yes';
\ir returning_profile_confirmation.sql
\endif
\endif

rollback;
