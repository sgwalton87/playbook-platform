-- Both install paths must retain the caller's RLS and restricted RPC grants.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_policies
     where schemaname='public' and tablename='playbook_records'
       and policyname='record_requires_active_session'
       and permissive='RESTRICTIVE' and cmd='ALL' and 'authenticated'=any(roles)
       and qual like '%record_session_active(%' and with_check like '%record_session_active(%'
  ) or not exists (
    select 1 from pg_catalog.pg_proc
     where oid=to_regprocedure('public.read_record_summary(uuid)')
       and not prosecdef and provolatile='s'
       and has_function_privilege('authenticated',oid,'EXECUTE')
       and not has_function_privilege('anon',oid,'EXECUTE')
  ) or not exists (
    select 1 from pg_catalog.pg_proc
     where oid=to_regprocedure('private.record_session_active()')
       and has_function_privilege('authenticated',oid,'EXECUTE')
       and not has_function_privilege('anon',oid,'EXECUTE')
  ) then
    raise exception 'Record session policy or summary read permissions differ from expected';
  end if;
end $$;
