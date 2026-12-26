-- Keep direct media kit calls aligned with Record publication eligibility.
-- Preserve existing privileges, the packet allowlist, block checks and projection.
do $migration$
declare
  creator text;
  resolver text;
  before_create constant text := 'if not private.current_user_is_onboarded_learner() then';
  on_read constant text := 'and portfolio_shares.target_use = ''nil''';
begin
  perform 'private.record_publication_learner(uuid)'::regprocedure;
  select pg_catalog.pg_get_functiondef(p.oid) into strict creator
    from pg_catalog.pg_proc p
   where p.oid = 'private.create_nil_media_kit_share(jsonb,timestamptz)'::regprocedure
     and p.prosecdef and p.proconfig @> array['search_path=""']
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE');
  select pg_catalog.pg_get_functiondef(p.oid) into strict resolver
    from pg_catalog.pg_proc p
   where p.oid = 'private.resolve_portfolio_share(text)'::regprocedure
     and p.prosecdef and p.proconfig @> array['search_path=""']
     and has_function_privilege('anon', p.oid, 'EXECUTE')
     and has_function_privilege('authenticated', p.oid, 'EXECUTE');

  if cardinality(string_to_array(creator, before_create)) <> 2
     or cardinality(string_to_array(resolver, on_read)) <> 2
     or strpos(resolver, 'not private.user_block_exists(auth.uid(), portfolio_shares.scholar_id)') = 0
     or strpos(creator || resolver, 'record_publication_learner') > 0 then
    raise exception 'Review media kit creation and resolution before changing eligibility';
  end if;

  -- Serialize creation with the profile update that retires previous consent.
  execute replace(creator, before_create, $guard$perform 1 from public.profiles where id = caller_id for share;
  if not found or not private.current_user_is_onboarded_learner()
     or not private.record_publication_learner(caller_id) then$guard$);
  execute replace(resolver, on_read, on_read ||
    E'\n     and private.record_publication_learner(portfolio_shares.scholar_id)');
end;
$migration$;

-- Do not revive earlier links when the learner regains access.
create or replace function private.retire_media_kits_on_owner_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.portfolio_shares set status = 'revoked'
   where scholar_id = new.id and target_use = 'nil' and status = 'active';
  return new;
end;
$$;
revoke all on function private.retire_media_kits_on_owner_change() from public, anon, authenticated;

create or replace trigger retire_media_kits_on_owner_change
  after update of is_active, onboarding_completed, profile_mode, role on public.profiles
  for each row when (
    old.is_active is distinct from new.is_active
    or old.onboarding_completed is distinct from new.onboarding_completed
    or coalesce(old.profile_mode,old.role) is distinct from coalesce(new.profile_mode,new.role)
    or (lower(btrim(coalesce(old.role::text, ''))) in ('admin','founder'))
       is distinct from (lower(btrim(coalesce(new.role::text, ''))) in ('admin','founder'))
  )
  execute function private.retire_media_kits_on_owner_change();
