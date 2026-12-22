-- Only distinguish a genuinely absent optional store from a stale API cache.
create or replace function public.record_activity_store_absent()
returns boolean language sql stable security invoker set search_path = ''
as $$ select to_regclass('public.student_activities') is null $$;
revoke all on function public.record_activity_store_absent() from public,anon;
grant execute on function public.record_activity_store_absent() to authenticated;
