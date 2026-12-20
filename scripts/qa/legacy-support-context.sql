-- Guarded upgrade test. Use a populated database before the ordered replay.
\set ON_ERROR_STOP on
begin;
select set_config('test.local_host', :'HOST', true);
do $$
begin
  if current_setting('test.local_host') is distinct from '127.0.0.1'
    or current_setting('pbos.disposable',true) is distinct from 'local-ci'
    or to_regclass('public.support_context_invalidations') is not null then
    raise exception 'Requires disposable legacy support database';
  end if;
end $$;

insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-00000000bc01','scholar-bc01@example.invalid'),
 ('00000000-0000-0000-0000-00000000bc02','parent-bc02@example.invalid'),
 ('00000000-0000-0000-0000-00000000bc03','parent-bc03@example.invalid');
insert into public.profiles(id,username,role) values
 ('00000000-0000-0000-0000-00000000bc01','scholar-bc01','scholar'),
 ('00000000-0000-0000-0000-00000000bc02','parent-bc02','parent'),
 ('00000000-0000-0000-0000-00000000bc03','parent-bc03','parent') on conflict(id) do nothing;
insert into public.support_relationships(scholar_id,supporter_id,supporter_email,relationship,status)
values ('00000000-0000-0000-0000-00000000bc01','00000000-0000-0000-0000-00000000bc02','parent-bc02@example.invalid','parent_guardian','active'),
       ('00000000-0000-0000-0000-00000000bc01',null,'pending-bc04@example.invalid','parent_guardian','removed');
create temp table snapshot_relationships on commit drop as select * from public.support_relationships;
\i :upgrade_file

do $$
begin
  if exists (select * from snapshot_relationships except select * from public.support_relationships)
    or exists (select * from public.support_relationships except select * from snapshot_relationships)
    or exists (select from public.support_context_invalidations) then
    raise exception 'Migration changed relationships or emitted a spurious signal';
  end if;
  if not exists (select from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='support_context_invalidations')
    or has_table_privilege('anon','public.support_context_invalidations','select')
    or has_table_privilege('authenticated','public.support_context_invalidations','insert,update,delete,truncate')
    or has_function_privilege('authenticated','private.signal_support_context_change()','execute') then
    raise exception 'Check publication or client permissions';
  end if;
end $$;

update public.support_relationships set status='removed'
where supporter_id='00000000-0000-0000-0000-00000000bc02';
update public.support_relationships set supporter_id='00000000-0000-0000-0000-00000000bc03',supporter_email='parent-bc03@example.invalid'
where supporter_id='00000000-0000-0000-0000-00000000bc02';
-- Preserve audited relationships. A status change is the supported revocation path.
update public.support_relationships set status='blocked'
where scholar_id='00000000-0000-0000-0000-00000000bc01';
do $$
begin
  if (select count(*) from public.support_relationships
      where scholar_id='00000000-0000-0000-0000-00000000bc01' and status='blocked') <> 2
      or not exists (select from public.relationship_security_events e
        join snapshot_relationships r on r.id=e.relationship_id
        where r.supporter_id='00000000-0000-0000-0000-00000000bc02') then
    raise exception 'Missing relationship or security history';
  end if;
  if (select count(*) from public.support_context_invalidations) <> 2 or
     (select count(*) from public.support_context_invalidations where revision=2) <> 2 then
    raise exception 'Expected one signal per affected supporter per change';
  end if;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-00000000bc02';
do $$
begin
  if (select count(*) from public.support_context_invalidations) <> 1 or
    not exists (select from public.support_context_invalidations where supporter_id=auth.uid()) then
    raise exception 'Invalidation visible to wrong supporter';
  end if;
end $$;
rollback;
\echo 'Legacy support PASS: preserved rows, no backfill, reassignment, audit history, null supporter, RLS and publication.'
