-- The privileged caller compares ownership and ACLs independently of the
-- application-role snapshot. Names, not OIDs, make the projection portable.
-- Include application, auth, storage, cron and extensions schemas, role memberships,
-- relation/RLS/ACL metadata and schema definitions independent of physical OID or column order.
-- pg_dump can canonicalize explicit default ACL to NULL; normalize defaults
-- to their effective named-role grants, preserving every grantor/grant option.
with scopes(nspname) as (values ('auth'),('storage'),('public'),('private'),('cron'),('extensions')),
facts(tag,value) as (
  select 'role',jsonb_build_array(r.rolname,r.rolsuper,r.rolinherit,r.rolcreaterole,r.rolcreatedb,
      r.rolcanlogin,r.rolreplication,r.rolconnlimit,r.rolvaliduntil,r.rolbypassrls,r.rolconfig)::text
  from pg_roles r
  union all
  select 'membership',jsonb_build_array(pg_get_userbyid(m.roleid),pg_get_userbyid(m.member),
      pg_get_userbyid(m.grantor),m.admin_option,m.inherit_option,m.set_option)::text from pg_auth_members m
  union all
  select 'extension',jsonb_build_array(e.extname,n.nspname,e.extversion,
      pg_get_userbyid(e.extowner),e.extrelocatable)::text
  from pg_extension e join pg_namespace n on n.oid=e.extnamespace
  union all
  select 'database_acl',jsonb_build_array(pg_get_userbyid(d.datdba),
     coalesce((select jsonb_agg(a::text order by a::text) from unnest(coalesce(d.datacl,acldefault('d',d.datdba))) a),'[]'::jsonb))::text
  from pg_database d where d.datname=current_database()
  union all
  select 'schema',jsonb_build_array(n.nspname,pg_get_userbyid(n.nspowner),
     coalesce((select jsonb_agg(a::text order by a::text) from unnest(coalesce(n.nspacl,acldefault('n',n.nspowner))) a),'[]'::jsonb))::text
  from pg_namespace n join scopes s on s.nspname=n.nspname
  union all
  select 'relation',jsonb_build_array(n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner),
      c.relrowsecurity,c.relforcerowsecurity,
      coalesce((select jsonb_agg(a::text order by a::text) from unnest(coalesce(c.relacl,acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) a),'[]'::jsonb))::text
  from pg_class c join pg_namespace n on n.oid=c.relnamespace join scopes s on s.nspname=n.nspname
  union all
  select 'column_definition',jsonb_build_array(n.nspname,c.relname,a.attname,
      format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,
      pg_get_expr(d.adbin,d.adrelid),
      case when a.attcollation=0 then null else a.attcollation::regcollation::text end)::text
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  join scopes s on s.nspname=n.nspname
  left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
  where a.attnum>0 and not a.attisdropped and c.relkind in ('r','p','v','m','f','c')
  union all
  select 'constraint',jsonb_build_array(n.nspname,c.relname,k.conname,
      pg_get_constraintdef(k.oid),k.convalidated,k.condeferrable,k.condeferred)::text
  from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
  join scopes s on s.nspname=n.nspname
  union all
  select 'index',jsonb_build_array(n.nspname,c.relname,pg_get_indexdef(c.oid),
      i.indisvalid,i.indisready,i.indisunique,i.indisprimary)::text
  from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace
  join scopes s on s.nspname=n.nspname
  union all
  select 'trigger',jsonb_build_array(n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid),t.tgenabled)::text
  from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
  join scopes s on s.nspname=n.nspname where not t.tgisinternal
  union all
  select 'view_definition',jsonb_build_array(n.nspname,c.relname,
      -- PostgreSQL pg_dump/reparse deparses two unused aliases in later
      -- UNION ALL arms of this one view differently; the first arm defines
      -- v.role and the outer predicate/output is unchanged. Normalize only
      -- these exact later-arm constant aliases, not any predicate or output.
      case when n.nspname='private' and c.relname='dsr_supervisors' then
        replace(replace(replace(replace(pg_get_viewdef(c.oid),
          $alias$'educator'::text AS role$alias$,$alias$'educator'::text$alias$),
          $alias$'educator'::text AS text$alias$,$alias$'educator'::text$alias$),
          $alias$'counselor'::text AS role$alias$,$alias$'counselor'::text$alias$),
          $alias$'counselor'::text AS text$alias$,$alias$'counselor'::text$alias$)
      else pg_get_viewdef(c.oid) end)::text
  from pg_class c join pg_namespace n on n.oid=c.relnamespace join scopes s on s.nspname=n.nspname
  where c.relkind in ('v','m')
  union all
  select 'routine_definition',jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),
      pg_get_functiondef(p.oid))::text
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace join scopes s on s.nspname=n.nspname
  where p.prokind in ('f','p','w')
  union all
  select 'column_acl',jsonb_build_array(n.nspname,c.relname,a.attname,
      coalesce((select jsonb_agg(x::text order by x::text) from unnest(a.attacl) x),'[]'::jsonb))::text
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  join scopes s on s.nspname=n.nspname where a.attnum>0 and not a.attisdropped and a.attacl is not null
  union all
  select 'routine',jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),
      pg_get_userbyid(p.proowner),p.prosecdef,
      coalesce((select jsonb_agg(a::text order by a::text) from unnest(coalesce(p.proacl,acldefault('f',p.proowner))) a),'[]'::jsonb))::text
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace join scopes s on s.nspname=n.nspname
  union all
  select 'type',jsonb_build_array(n.nspname,t.typname,pg_get_userbyid(t.typowner),
      coalesce((select jsonb_agg(a::text order by a::text) from unnest(coalesce(t.typacl,acldefault('T',t.typowner))) a),'[]'::jsonb))::text
  from pg_type t join pg_namespace n on n.oid=t.typnamespace join scopes s on s.nspname=n.nspname
  union all
  select 'policy',to_jsonb(p)::text from pg_policies p join scopes s on s.nspname=p.schemaname
  union all
  select 'default_acl',jsonb_build_array(pg_get_userbyid(d.defaclrole),coalesce(n.nspname,'global'),
      d.defaclobjtype,coalesce((select jsonb_agg(a::text order by a::text) from unnest(d.defaclacl) a),'[]'::jsonb))::text
  from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
  where d.defaclnamespace=0 or n.nspname in (select nspname from scopes)
)
select encode(sha256(convert_to(string_agg(tag||':'||value,E'\n' order by tag,value),'UTF8')),'hex') from facts;
