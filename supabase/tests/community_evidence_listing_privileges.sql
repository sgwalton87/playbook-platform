-- Run after migrations. Missing roles or function must fail the check.
do $$
declare
  listing regprocedure := 'public.get_own_community_verification_documents()'::regprocedure;
begin
  if has_function_privilege('anon', listing, 'EXECUTE') then
    raise exception 'Anonymous callers can execute the private evidence listing';
  end if;
  if not has_function_privilege('authenticated', listing, 'EXECUTE') then
    raise exception 'Signed-in evidence listing is unavailable';
  end if;
end;
$$;
