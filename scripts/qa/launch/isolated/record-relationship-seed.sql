-- T03 synthetic historical lineage fixture. Invoked only by the guarded hosted workflow.
begin;
do $$
declare
  a uuid := 'f03c0000-0000-4000-8000-000000000001';
  b uuid := 'f03c0000-0000-4000-8000-000000000002';
  m uuid := 'f03c0000-0000-4000-8000-000000000003';
  x uuid := 'f03c0000-0000-4000-8000-000000000004';
  actor uuid;
begin
  foreach actor in array array[a,b,m,x] loop
    insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
    insert into public.profiles(id,username,role,profile_mode,is_active,onboarding_completed)
      values(actor,'t03'||right(actor::text,12),
        case when actor in (m,x) then 'mentor' else 'scholar' end,
        case when actor in (m,x) then 'mentor' else 'scholar' end,true,true)
      on conflict(id) do update set role=excluded.role,profile_mode=excluded.profile_mode,is_active=true,onboarding_completed=true;
  end loop;
  insert into public.playbook_records(id,profile_id,status,summary,created_at,updated_at) values
    ('f03c0000-0000-4000-8000-000000000011',a,'active','Current','2026-01-01','2026-01-01'),
    ('f03c0000-0000-4000-8000-000000000012',a,'archived','Historical','2025-01-01','2025-01-01'),
    ('f03c0000-0000-4000-8000-000000000013',b,'active','Peer','2026-01-01','2026-01-01');
  insert into public.achievements(id,record_id,title,created_at,updated_at) values
    ('f03c0000-0000-4000-8000-000000000021','f03c0000-0000-4000-8000-000000000011','Same Title','2026-01-01','2026-01-01'),
    ('f03c0000-0000-4000-8000-000000000022','f03c0000-0000-4000-8000-000000000012','Same Title','2025-01-01','2025-01-01'),
    ('f03c0000-0000-4000-8000-000000000023','f03c0000-0000-4000-8000-000000000013','Same Title','2026-01-01','2026-01-01');
  insert into public.support_relationships(id,scholar_id,supporter_id,supporter_email,relationship,permissions,created_at) values
    ('f03c0000-0000-4000-8000-000000000031',a,m,m::text||'@example.invalid','mentor','["support_tasks"]','2026-01-01'),
    ('f03c0000-0000-4000-8000-000000000032',b,m,m::text||'@example.invalid','mentor','["support_tasks"]','2026-01-01');
end $$;
commit;
