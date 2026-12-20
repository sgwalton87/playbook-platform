-- Playbook OS Engineering, December 20, 2026. Disposable CI only.
-- Simulate disabling both Office RPCs without deleting operational evidence.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_setting('pbos.disposable', true) is distinct from 'local-ci' then
    raise exception 'Requires the guarded localhost certification workflow';
  end if;
  if exists (select from private.office_cases) or exists (select from private.office_history) then
    raise exception 'Expected a fresh Office installation';
  end if;
  if (select count(*) from pg_class where oid in
      ('private.office_cases'::regclass,'private.office_history'::regclass) and relrowsecurity) <> 2
    or exists (
      select from (values ('anon'), ('authenticated')) r(role_name)
      cross join (values ('private.office_cases'),('private.office_history')) t(table_name)
      where has_table_privilege(r.role_name::name,t.table_name,'SELECT,INSERT,UPDATE,DELETE')
    ) then raise exception 'Expected private RLS tables without client access'; end if;
  if has_function_privilege('anon','public.office_v1(text,text,integer,jsonb,text[])','execute')
    or has_function_privilege('anon','private.office_v1(text,text,integer,jsonb,text[])','execute') then
    raise exception 'Unexpected anonymous Office access';
  end if;
end $$;

-- Only COUNT(*) is used from the optional hosted legacy relation.
-- The code baseline does not create it. Keep the substitute transaction-local.
create table public.enrollments (id integer primary key);
insert into public.enrollments values (1),(2);
insert into auth.users(id,email) values
  ('00000000-0000-4000-8000-00000000af01','office-enabled@example.invalid'),
  ('00000000-0000-4000-8000-00000000af02','office-inactive@example.invalid');
insert into public.profiles(id,username,role,is_active,is_admin,onboarding_completed)
values
  ('00000000-0000-4000-8000-00000000af01','office_enabled','admin',true,true,true),
  ('00000000-0000-4000-8000-00000000af02','office_inactive','admin',false,true,true)
on conflict(id) do update set role='admin',is_active=excluded.is_active,is_admin=true,onboarding_completed=true;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000af02';
do $$
begin
  begin
    perform public.office_v1('reports');
    raise exception 'Inactive operator read a report';
  exception when insufficient_privilege then null;
  end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000af01';
do $$
declare
  report jsonb;
  cmd jsonb := '{"action":"Create","topic":"Other","subject":"Disposable access check","requestId":"00000000-0000-4000-8000-00000000af03"}';
begin
  perform public.office_v1('support',command=>cmd);
  perform public.office_v1('support',command=>cmd);
  report := public.office_v1('reports');
  if report #>> '{metrics,Course enrollments}' is distinct from '2'
    or report #>> '{metrics,Unresolved cases}' is distinct from '1'
    or (report #>> '{metrics,Verification requests}')::bigint is distinct from
        (select count(*) from public.get_verification_review_queue()) then
    raise exception 'Unexpected Office, enrollment or verification totals';
  end if;
end $$;
reset role;

create temporary table saved_cases on commit drop as select * from private.office_cases;
create temporary table saved_history on commit drop as select * from private.office_history;
do $$
begin
  if (select count(*) from saved_cases) <> 1 or (select count(*) from saved_history) <> 1
    or not exists (select from saved_cases c join saved_history h on h.case_id=c.id
                   where h.action='Create' and h.actor=c.created_by and c.state='Open') then
    raise exception 'Expected one open case and one creation event';
  end if;
end $$;

-- Application rollback must preserve the old verification surface.
revoke execute on function public.office_v1(text,text,integer,jsonb,text[]),
  private.office_v1(text,text,integer,jsonb,text[]) from authenticated;
set local role authenticated;
do $$
begin
  begin
    perform public.office_v1('reports');
    raise exception 'Public Office call still permitted after rollback';
  exception when insufficient_privilege then null;
  end;
  begin
    perform private.office_v1('reports','',0,null,null);
    raise exception 'Private Office call still permitted after rollback';
  exception when insufficient_privilege then null;
  end;
  perform count(*) from public.get_verification_review_queue();
end $$;
reset role;

-- Rolling back the dashboard must not reopen the review queue for an inactive operator.
update public.profiles set is_active=false where id='00000000-0000-4000-8000-00000000af01';
set local role authenticated;
do $$
begin
  begin
    perform count(*) from public.get_verification_review_queue();
    raise exception 'Dashboard rollback restored inactive review access';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
update public.profiles set is_active=true where id='00000000-0000-4000-8000-00000000af01';

grant execute on function private.office_v1(text,text,integer,jsonb,text[]),
  public.office_v1(text,text,integer,jsonb,text[]) to authenticated;
set local role authenticated;
do $$
begin
  if public.office_v1('support') #>> '{rows,0,label}' is distinct from 'Disposable access check'
    or public.office_v1('reports') #>> '{metrics,Unresolved cases}' is distinct from '1' then
    raise exception 'Restored operator cannot see the original case';
  end if;
end $$;
reset role;
do $$
begin
  if (select count(*) from private.office_cases) <> 1
    or (select count(*) from private.office_history) <> 1
    or exists (select * from saved_cases except select * from private.office_cases)
    or exists (select * from saved_history except select * from private.office_history) then
    raise exception 'Case or audit evidence changed across rollback';
  end if;
end $$;
rollback;
\echo 'Office rollback PASS: inactive denied, report totals verified, both RPCs denied, queue available, case and event restored unchanged.'
