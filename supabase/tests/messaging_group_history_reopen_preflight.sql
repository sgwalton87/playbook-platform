\set ON_ERROR_STOP on
begin;
create temporary table fixture (a uuid, b uuid, peer uuid, outsider uuid, group_id uuid);
grant select on fixture to authenticated;
create temporary table history (conversation uuid, before_block uuid, during_block uuid, after_block uuid);
grant select, insert on history to authenticated;
insert into fixture values (gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
insert into auth.users(id,email)
select id, 'm27-history-' || id || '@example.invalid'
from fixture cross join lateral unnest(array[a,b,peer,outsider]) u(id);
insert into public.profiles(id,username,role)
select id, 'm27_' || replace(id::text,'-',''), 'scholar'
from fixture cross join lateral unnest(array[a,b,peer,outsider]) u(id);
insert into public.groups(id,name,creator_id,is_private)
select group_id,'Synthetic reopen group',a,true from fixture;
insert into public.group_members(group_id,profile_id,role)
select group_id,id,case when id=a then 'owner' else 'member' end
from fixture cross join lateral unnest(array[a,b,peer]) u(id);

set local role authenticated;
do $$
declare
  f fixture%rowtype;
  conversation uuid;
  before_block uuid;
  during_block uuid;
  after_block uuid;
begin
  select * into f from fixture;
  perform set_config('request.jwt.claim.sub',f.a::text,true);
  conversation := public.ensure_group_conversation(f.group_id);
  insert into public.pbos_messages(conversation_id,sender_id,body,idempotency_key,delivery_state)
  values (conversation,f.a,'before','m27-history-before','PENDING') returning id into before_block;
  perform public.finalize_governed_message_delivery(before_block,'[]');

  perform public.set_user_block(f.b,true);
  perform set_config('request.jwt.claim.sub',f.b::text,true);
  perform public.set_user_block(f.a,true);
  perform set_config('request.jwt.claim.sub',f.a::text,true);
  insert into public.pbos_messages(conversation_id,sender_id,body,idempotency_key,delivery_state,created_at)
  values (conversation,f.a,'during','m27-history-during','PENDING',now()-interval '1 day') returning id into during_block;
  insert into public.pbos_message_attachments(
    conversation_id,message_id,uploader_id,storage_path,original_name,mime_type,byte_size
  ) values
    (conversation,null,f.a,conversation || '/' || f.a || '/m27-blocked.txt',
     'm27-blocked.txt','text/plain',10),
    (conversation,null,f.a,conversation || '/' || f.a || '/m27-eligible.txt',
     'm27-eligible.txt','text/plain',10),
    (conversation,null,f.a,conversation || '/' || f.a || '/m27-staged.txt',
     'm27-staged.txt','text/plain',10);
  update public.pbos_message_attachments
  set message_id=during_block
  where storage_path=conversation || '/' || f.a || '/m27-blocked.txt';
  if not found then raise exception 'Fixture attachment was not bound'; end if;
  update public.pbos_message_attachments
  set message_id=before_block
  where storage_path=conversation || '/' || f.a || '/m27-eligible.txt';
  if not found then raise exception 'Eligible fixture attachment was not bound'; end if;
  perform public.finalize_governed_message_delivery(during_block,'[]');
  perform set_config('request.jwt.claim.sub',f.b::text,true);
  if exists (select 1 from public.pbos_messages where id in (before_block,during_block)) then
    raise exception 'Active bilateral block exposed group history';
  end if;

  perform public.set_user_block(f.a,false);
  if exists (select 1 from public.pbos_messages where id=before_block) then
    raise exception 'Unblocking one direction removed the other block';
  end if;
  perform set_config('request.jwt.claim.sub',f.a::text,true);
  perform public.set_user_block(f.b,false);
  insert into public.pbos_messages(conversation_id,sender_id,body,idempotency_key,delivery_state)
  values (conversation,f.a,'after','m27-history-after','PENDING') returning id into after_block;
  perform public.finalize_governed_message_delivery(after_block,'[]');

  perform set_config('request.jwt.claim.sub',f.b::text,true);
  if exists (select 1 from public.pbos_messages where id in (before_block,during_block,after_block)) then
    raise exception 'Unblock restored group history before explicit reopen';
  end if;
  insert into history values (conversation,before_block,during_block,after_block);
end;
$$;
reset role;

-- Removing the author does not remove the viewer's permission to reopen eligible history.
delete from public.group_members
using fixture
where group_members.group_id=fixture.group_id and profile_id=fixture.a;

set local role authenticated;
do $$
declare
  f fixture%rowtype;
  h history%rowtype;
  conversation uuid;
  before_block uuid;
  during_block uuid;
  after_block uuid;
begin
  select * into f from fixture;
  select * into h from history;
  conversation := h.conversation;
  before_block := h.before_block;
  during_block := h.during_block;
  after_block := h.after_block;
  perform set_config('request.jwt.claim.sub',f.b::text,true);
  perform public.reopen_group_message_history(conversation);
  perform public.reopen_group_message_history(conversation);
  if (select count(*) from public.pbos_messages where id in (before_block,after_block)) <> 2 then
    raise exception 'Explicit reopen did not restore eligible former-member history';
  end if;
  if not exists (
    select 1 from public.pbos_message_attachments where conversation_id=conversation and message_id=before_block
  ) then raise exception 'Reopen did not restore an eligible former-member attachment'; end if;
  if exists (
    select 1 from public.pbos_message_attachments
    where conversation_id=conversation and (message_id=during_block or message_id is null)
  ) then raise exception 'Reopen exposed blocked or staged group attachment metadata'; end if;
  if exists (select 1 from public.pbos_messages where id=during_block) then
    raise exception 'Blocked interval message reappeared after explicit reopen';
  end if;
  begin
    perform public.report_governed_message(during_block,conversation);
    raise exception 'Report returned a hidden message';
  exception when sqlstate 'P0002' then
    null;
  end;

  perform set_config('request.jwt.claim.sub',f.peer::text,true);
  if (select count(*) from public.pbos_messages where id in (before_block,during_block,after_block)) <> 3 then
    raise exception 'Unrelated member lost group history';
  end if;
  perform set_config('request.jwt.claim.sub',f.outsider::text,true);
  begin
    perform public.reopen_group_message_history(conversation);
    raise exception 'Outsider reopened group history';
  exception when sqlstate '42501' then
    null;
  end;
end;
$$;
reset role;
rollback;
