-- Apply the account block before loading any profile, athlete or media data.
-- Keep the existing opaque-link checks, projection, grants and owner intact.
do $migration$
declare
  definition text;
  anchor constant text := 'and portfolio_shares.status = ''active''';
begin
  select pg_catalog.pg_get_functiondef(p.oid) into strict definition
    from pg_catalog.pg_proc p
   where p.oid = 'private.resolve_portfolio_share(text)'::regprocedure
     and p.prosecdef
     and p.proconfig @> array['search_path=""']
     and to_regprocedure('private.user_block_exists(uuid,uuid)') is not null;

  if cardinality(string_to_array(definition, anchor)) <> 2
     or position('user_block_exists' in definition) > 0 then
    raise exception 'Review the portfolio resolver before applying the block check';
  end if;

  execute replace(definition, anchor,
    anchor || E'\n     and not private.user_block_exists(auth.uid(), portfolio_shares.scholar_id)');
end;
$migration$;
