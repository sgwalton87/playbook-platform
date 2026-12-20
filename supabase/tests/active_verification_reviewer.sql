\set ON_ERROR_STOP on
begin;
select set_config('test.local_host', :'HOST', true);
do $$
begin
  if current_setting('test.local_host') is distinct from '127.0.0.1' then
    raise exception 'Disposable localhost only';
  end if;
  if has_function_privilege('authenticated','private.current_user_is_verification_reviewer()','execute')
     or has_function_privilege('anon','private.current_user_is_verification_reviewer()','execute') then
    raise exception 'Reviewer predicate must remain private';
  end if;
end $$;

select gen_random_uuid() as fixture_id \gset
insert into auth.users(id,email) values (:'fixture_id', :'fixture_id' || '@example.invalid');
insert into public.profiles(id,username) values (:'fixture_id','qa' || left(:'fixture_id',8))
  on conflict(id) do nothing;
update public.profiles set role='admin',is_active=true,is_admin=false where id=:'fixture_id';
select set_config('request.jwt.claim.sub', :'fixture_id', true);
set local role authenticated;
-- Positive control ensures a blanket permission failure cannot pass.
select count(*) from public.get_verification_review_queue();
reset role;
update public.profiles set is_active=false where id=:'fixture_id';
set local role authenticated;
do $$
begin
  begin
    perform 1 from public.get_verification_review_queue();
    raise exception 'Deactivated reviewer kept queue access';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_verification_request('coach',gen_random_uuid(),'under_review',null);
    raise exception 'Deactivated reviewer retained decision authority';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
-- Active, separately designated administrators must retain review access.
update public.profiles set role='scholar',is_admin=true,is_active=true where id=:'fixture_id';
set local role authenticated;
select count(*) from public.get_verification_review_queue();
rollback;
