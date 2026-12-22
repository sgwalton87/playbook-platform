-- Keep the definer search path empty. Qualify only the pgcrypto dependency.
do $repair$
declare
  target regprocedure := 'private.create_nil_media_kit_share(jsonb,timestamptz)'::regprocedure;
  definition text := pg_get_functiondef(target);
  original constant text := 'encode(gen_random_bytes(32), ''hex'')';
  qualified text;
begin
  select format('encode(%I.gen_random_bytes(32), ''hex'')', n.nspname)
    into strict qualified
    from pg_extension x join pg_namespace n on n.oid=x.extnamespace
    where x.extname='pgcrypto'
      and to_regprocedure(format('%I.gen_random_bytes(integer)', n.nspname)) is not null;
  if strpos(definition,qualified)>0 then return; end if;
  if strpos(definition,original)=0 then raise exception 'Unexpected media kit function. Review before applying.'; end if;
  execute replace(definition,original,qualified);
end $repair$;
