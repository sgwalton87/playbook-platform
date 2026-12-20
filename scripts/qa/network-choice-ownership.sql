-- Playbook OS Engineering, December 20, 2026. Disposable upgrade regression for private network decisions.
\set ON_ERROR_STOP on
begin;
select set_config('test.local_host', :'HOST', true);
do $$
begin
  if current_setting('test.local_host') is distinct from '127.0.0.1'
     or current_setting('pbos.disposable',true) is distinct from 'local-ci' then
    raise exception 'Requires the disposable localhost workflow';
  end if;
  if not (select relrowsecurity from pg_class where oid='private.network_action_choices'::regclass)
    or has_table_privilege('authenticated','private.network_action_choices','select,insert,update,delete')
    or has_table_privilege('anon','private.network_action_choices','select,insert,update,delete')
    or has_function_privilege('anon','public.network_action_choice(uuid,text,uuid,text)','execute')
    or has_function_privilege('anon','private.network_action_choice(uuid,text,uuid,text)','execute') then
    raise exception 'Unexpected network choice privileges';
  end if;
end $$;

insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-00000000ac01','choices-one@example.invalid'),
 ('00000000-0000-4000-8000-00000000ac02','choices-two@example.invalid');
insert into public.profiles(id,username,role,profile_mode,onboarding_completed)
values ('00000000-0000-4000-8000-00000000ac01','choices_one','scholar','scholar',true),
       ('00000000-0000-4000-8000-00000000ac02','choices_two','scholar','scholar',true)
on conflict(id) do update set role='scholar',profile_mode='scholar',onboarding_completed=true;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000ac01';
do $$
declare
  first_choice jsonb;
  second_choice jsonb;
  restored jsonb;
begin
  first_choice := public.network_action_choice(auth.uid(),'invite',null,'planned');
  second_choice := public.network_action_choice(auth.uid(),'invite',(first_choice->>'revision')::uuid,'later');
  if first_choice->>'decision' is distinct from 'planned' or second_choice->>'decision' is distinct from 'later' then
    raise exception 'Owner control failed';
  end if;
  begin
    perform public.network_action_choice(auth.uid(),'invite',(first_choice->>'revision')::uuid,'dismissed');
    raise exception 'Stale revision accepted';
  exception when raise_exception then
    if sqlerrm <> 'Reload the current choice' then raise; end if;
  end;
  restored := public.network_action_choice(auth.uid(),'invite',(second_choice->>'revision')::uuid,'undo');
  if restored->>'decision' is distinct from 'planned' or restored->>'canUndo' is distinct from 'false' then
    raise exception 'Undo did not restore the original choice';
  end if;
  perform set_config('test.saved_revision',restored->>'revision',true);
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000ac02';
do $$
declare
  other_owner uuid := '00000000-0000-4000-8000-00000000ac01';
begin
  if public.network_action_choice(auth.uid(),'invite',null,'read')->>'decision' is distinct from 'undecided' then
    raise exception 'Choices leaked between owners';
  end if;
  begin
    perform public.network_action_choice(other_owner,'invite',null,'read');
    raise exception 'Cross-owner read allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform private.network_action_choice(other_owner,'invite',current_setting('test.saved_revision')::uuid,'dismissed');
    raise exception 'Cross-owner change allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$
begin
  if (select count(*) from private.network_action_choices) <> 1 or not exists (
    select from private.network_action_choices where owner_id='00000000-0000-4000-8000-00000000ac01'
      and decision='planned' and revision=current_setting('test.saved_revision')::uuid
  ) then raise exception 'Original choice changed'; end if;
end $$;
rollback;
\echo 'Network choices PASS: owner write, stale revision denial, undo, cross-owner denial and unchanged receipt.'
