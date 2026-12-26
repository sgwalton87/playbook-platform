-- Preserve the existing signatures, owners, grants and all relationship-specific checks.
-- Bind only the two known definitions. A changed contract stops this migration.
do $migration$
declare
  target regprocedure;
  source text;
  old_default constant text := 'desired_status text DEFAULT ''accepted''::text';
  guard constant text := 'if desired_status not in (''accepted'', ''declined'') then';
begin
  foreach target in array array[
    'private.claim_support_invitation(text,text)'::regprocedure,
    'public.claim_support_invitation(text,text)'::regprocedure
  ] loop
    source := pg_catalog.pg_get_functiondef(target);
    if pg_catalog.strpos(source, old_default) = 0 then
      raise exception 'Unexpected invitation decision default on %', target;
    end if;
    -- Keep the optional SQL argument for compatibility but never infer consent.
    source := pg_catalog.replace(source, old_default, 'desired_status text DEFAULT NULL::text');
    if target = 'private.claim_support_invitation(text,text)'::regprocedure then
      if pg_catalog.strpos(source, guard) = 0 then
        raise exception 'Unknown private invitation decision guard';
      end if;
      source := pg_catalog.replace(source, guard,
        'if desired_status is null or desired_status not in (''accepted'', ''declined'') then');
    elsif pg_catalog.strpos(source, 'private.claim_support_invitation(invitation_token, desired_status)') = 0 then
      raise exception 'Unknown public invitation wrapper';
    end if;
    execute source;
  end loop;
end;
$migration$;
