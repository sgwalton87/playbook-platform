-- Intake only. No access to files, supervisor decisions or issuance.
create function private.dsr_review(expected_owner uuid, submit_request boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  learner uuid := auth.uid();
  subject_line text := 'DSR seal review / Scholar ' || learner::text;
  ticket private.office_cases;
begin
  if learner is null or learner is distinct from expected_owner or
    private.current_user_is_onboarded_learner() is not true or
    not exists(select 1 from public.profiles where id=learner and is_active is true)
    then raise insufficient_privilege; end if;
  if submit_request then
    perform pg_advisory_xact_lock(hashtextextended(subject_line,0));
  end if;
  select * into ticket from private.office_cases
    where created_by=learner and subject=subject_line
    order by (state<>'Resolved') desc, updated_at desc limit 1;
  if submit_request and (ticket.id is null or ticket.state='Resolved') then
    insert into private.office_cases(topic,subject,created_by,create_request_id)
      values('Program question',subject_line,learner,gen_random_uuid()) returning * into ticket;
    insert into private.office_history(case_id,actor,action) values(ticket.id,learner,'DSR review requested');
  end if;
  return jsonb_build_object('reference',left(ticket.id::text,8),'state',ticket.state);
end $$;
create function public.dsr_review(expected_owner uuid, submit_request boolean)
returns jsonb language sql security invoker set search_path='' as $$
  select private.dsr_review(expected_owner,submit_request);
$$;
revoke all on function private.dsr_review(uuid,boolean),public.dsr_review(uuid,boolean) from public,anon;
grant execute on function private.dsr_review(uuid,boolean),public.dsr_review(uuid,boolean) to authenticated;
