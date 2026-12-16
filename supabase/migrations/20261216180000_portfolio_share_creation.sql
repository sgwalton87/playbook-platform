-- Bind the existing restricted command to pgcrypto without widening its search path.
-- Clean replays and managed installations can install pgcrypto in different schemas.
do $migration$
declare
  crypto_schema name;
  definition text;
  original constant text := 'encode(gen_random_bytes(32), ''hex'')';
begin
  select n.nspname into strict crypto_schema
    from pg_catalog.pg_extension e
    join pg_catalog.pg_namespace n on n.oid = e.extnamespace
    join pg_catalog.pg_depend d on d.refobjid = e.oid
      and d.refclassid = 'pg_catalog.pg_extension'::regclass
      and d.classid = 'pg_catalog.pg_proc'::regclass and d.deptype = 'e'
   where e.extname = 'pgcrypto'
     and d.objid = to_regprocedure(format('%I.gen_random_bytes(integer)', n.nspname));

  select pg_catalog.pg_get_functiondef(p.oid) into definition
    from pg_catalog.pg_proc p
   where p.oid = to_regprocedure('private.create_nil_media_kit_share(jsonb,timestamptz)')
     and p.prosecdef and p.proconfig @> array['search_path=""']
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE');

  if definition is null or array_length(string_to_array(definition, original), 1) <> 2 then
    raise exception 'Review the existing private media kit command, random source and grants';
  end if;

  -- CREATE OR REPLACE keeps the same function identity, owner and privileges.
  execute replace(definition, original, format('encode(%I.gen_random_bytes(32), ''hex'')', crypto_schema));
end;
$migration$;
