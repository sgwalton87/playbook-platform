-- Run after all source migrations and before the dump.
begin;
do $$
declare
  a uuid := 'f03c0000-0000-4000-8000-000000000001';
  m uuid := 'f03c0000-0000-4000-8000-000000000003';
  r uuid := 'f03c0000-0000-4000-8000-000000000011';
  link uuid := 'f03c0000-0000-4000-8000-000000000031';
  s uuid := 'f03c0000-0000-4000-8000-000000000101';
  revision timestamptz;
begin
  insert into auth.sessions(id,user_id,not_after) values(s,a,now()+interval '1 day');
  select updated_at into strict revision from public.playbook_records where id=r;
  perform set_config('request.jwt.claim.sub',m::text,true);
  set local role authenticated;
  perform public.set_active_support_scholar_context(link);
  if (select relationship_id from public.get_active_support_scholar_context()) is distinct from link then
    raise exception 'Initial support context missing';
  end if;
  reset role;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',s)::text,true);
  set local role authenticated;
  if (select id from public.read_record_summary(a)) is distinct from r then
    raise exception 'Owner record missing';
  end if;
  perform public.correct_record_summary(r,revision,'f03c0000-0000-4000-8000-000000000041','Corrected',true);
  perform public.revoke_support_relationship(link);
  reset role;
end $$;
commit;
