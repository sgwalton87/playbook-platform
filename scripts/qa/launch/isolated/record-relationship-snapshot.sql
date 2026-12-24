-- One digest over fixture rows and relevant catalog definitions. No raw values returned.
with snapshot as (
  select 'records' as tag,to_jsonb(r)::text as value from public.playbook_records r where profile_id::text like 'f03c0000-%'
  union all select 'achievements',to_jsonb(a)::text from public.achievements a where id::text like 'f03c0000-%'
  union all select 'relations',to_jsonb(r)::text from public.support_relationships r where supporter_id::text like 'f03c0000-%'
  union all select 'contexts',to_jsonb(c)::text from public.active_support_scholar_contexts c where supporter_id::text like 'f03c0000-%'
  union all select 'invalidations',to_jsonb(c)::text from public.support_context_invalidations c where supporter_id::text like 'f03c0000-%'
  union all select 'receipts',to_jsonb(c)::text from private.record_summary_receipts c where actor::text like 'f03c0000-%'
  union all select 'policies',to_jsonb(p)::text from pg_policies p where schemaname in ('public','private')
    and tablename in ('playbook_records','achievements','support_relationships','active_support_scholar_contexts','support_context_invalidations','record_summary_receipts')
  union all select 'columns',to_jsonb(c)::text from information_schema.columns c where table_schema in ('public','private') and table_name in ('playbook_records','achievements','support_relationships','active_support_scholar_contexts','support_context_invalidations','record_summary_receipts')
  union all select 'grants',to_jsonb(g)::text from information_schema.table_privileges g where table_schema in ('public','private') and table_name in ('playbook_records','achievements','support_relationships','active_support_scholar_contexts','support_context_invalidations','record_summary_receipts')
  union all select 'rls',n.nspname||'.'||c.relname||':'||c.relrowsecurity::text||':'||c.relforcerowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relname in ('playbook_records','achievements','support_relationships','active_support_scholar_contexts','support_context_invalidations','record_summary_receipts')
  union all select 'constraints',conname||':'||pg_get_constraintdef(oid) from pg_constraint where conrelid in('public.playbook_records'::regclass,'public.achievements'::regclass,'public.support_relationships'::regclass,'public.active_support_scholar_contexts'::regclass,'public.support_context_invalidations'::regclass,'private.record_summary_receipts'::regclass)
)
select encode(sha256(convert_to(string_agg(tag||':'||value,E'\n' order by tag,value),'UTF8')),'hex') from snapshot;
