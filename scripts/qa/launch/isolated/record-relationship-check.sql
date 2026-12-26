-- Pure assertions only; the restored DB must pass the same checks as source.
begin;
do $$
declare
  a uuid := 'f03c0000-0000-4000-8000-000000000001';
  b uuid := 'f03c0000-0000-4000-8000-000000000002';
  m uuid := 'f03c0000-0000-4000-8000-000000000003';
  x uuid := 'f03c0000-0000-4000-8000-000000000004';
  r uuid := 'f03c0000-0000-4000-8000-000000000011';
  link uuid := 'f03c0000-0000-4000-8000-000000000031';
  peerlink uuid := 'f03c0000-0000-4000-8000-000000000032';
  s uuid := 'f03c0000-0000-4000-8000-000000000101';
begin
  if (select array_agg(id order by id) from public.playbook_records where profile_id in(a,b)) is distinct from
    array[r,'f03c0000-0000-4000-8000-000000000012'::uuid,'f03c0000-0000-4000-8000-000000000013'::uuid]
  then raise exception 'Historical record identities changed'; end if;
  if (select array_agg(record_id order by id) from public.achievements where id::text like 'f03c0000-%') is distinct from
    array[r,'f03c0000-0000-4000-8000-000000000012'::uuid,'f03c0000-0000-4000-8000-000000000013'::uuid]
  then raise exception 'Historical achievement lineage changed'; end if;
  if (select array_agg(id order by id) from public.support_relationships where supporter_id=m) is distinct from array[link,peerlink]
    or not exists (select 1 from public.support_relationships where id=link and status='removed' and permissions='[]' and ended_at is not null and ended_by=a)
    or not exists (select 1 from private.record_summary_receipts where actor=a and record_id=r and request_key='f03c0000-0000-4000-8000-000000000041')
  then raise exception 'Relationship or receipt lost'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',s)::text,true);
  set local role authenticated;
  if (select summary from public.read_record_summary(a)) is distinct from 'Corrected' then raise exception 'Owner summary changed'; end if;
  begin
    perform 1 from public.read_record_summary(b);
    raise exception 'Foreign Record disclosed';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',m::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',m)::text,true);
  if exists(select 1 from public.get_active_support_scholar_context()) or
    (select array_agg(relationship_id order by relationship_id) from public.get_available_support_scholar_contexts()) is distinct from array[peerlink]
  then raise exception 'Removed context reopened or peer relationship lost'; end if;
  begin
    perform public.set_active_support_scholar_context(link);
    raise exception 'Removed relationship was selectable';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',x::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',x)::text,true);
  if exists(select 1 from public.get_available_support_scholar_contexts()) or exists(select 1 from public.support_relationships where id in(link,peerlink))
  then raise exception 'Cross-tenant relationship disclosed'; end if;
  reset role;
end $$;
rollback;
