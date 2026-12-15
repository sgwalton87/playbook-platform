-- Nonprofit only. No client table grants, no default operators, no preconfigured key.
create schema workshop_finance;
revoke all on schema workshop_finance from public,anon,authenticated;
create table workshop_finance.gate (
 singleton boolean primary key default true check(singleton), key_hash bytea not null check(octet_length(key_hash)=32)
);
create table workshop_finance.operators(user_id uuid primary key references public.profiles(id));
create table workshop_finance.partners(
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 180),
 email text not null check(email ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+$'),
 enabled boolean not null default true, created_by uuid not null, created_at timestamptz not null default now()
);
create unique index workshop_contact on workshop_finance.partners(lower(name),lower(email));
create table workshop_finance.bookings(
 id uuid primary key default gen_random_uuid(),partner uuid not null references workshop_finance.partners,
 title text not null check(length(title) between 1 and 180),day date not null,quantity integer not null check(quantity>0),
 expires timestamptz not null default now()+interval '7 days',created_by uuid not null,created_at timestamptz not null default now(),
 state text not null default 'invited' check(state in ('invited','pending','declined','approved','signed','issuing','invoiced')),
 kind text check(kind in ('rate','honorarium')), unit_cents bigint check(unit_cents>0),
 total_cents bigint check(total_cents between 1 and 9007199254740991), offered_at timestamptz,
 decided_by uuid,decided_at timestamptz, signed_ref text unique, po_ref text, signed_by uuid, signed_at timestamptz,
 customer text,issue_day date,due_day date check(due_day>=issue_day),issued_by uuid, attempted_at timestamptz,
 provider_org text,invoice text unique,paid_cents bigint check(paid_cents between 0 and total_cents),
 scheduled_cents bigint check(scheduled_cents between 0 and total_cents-paid_cents),
 last_attempt timestamptz,last_sync timestamptz, sync_hold boolean not null default false,completed_at timestamptz, completed_by uuid,
 unique(partner,day,title)
);
create index workshop_sync_priority on workshop_finance.bookings(last_attempt nulls first) where state='invoiced';
create table workshop_finance.notes(
 id uuid primary key default gen_random_uuid(),partner uuid not null references workshop_finance.partners,
 author uuid not null,body text not null check(length(trim(body)) between 1 and 2000),created_at timestamptz not null default now()
);
create index workshop_notes_history on workshop_finance.notes(partner,created_at);
create table workshop_finance.allocations(
 payment_id text primary key, booking uuid not null references workshop_finance.bookings,
 cents bigint not null check(cents>0),paid_day date not null,recorded_at timestamptz not null default now()
);
create index workshop_allocations on workshop_finance.allocations(booking);
create table workshop_finance.mail(
 booking uuid not null references workshop_finance.bookings,event text not null,primary key(booking,event),
 state text not null default 'queued' check(state in ('queued','sending','accepted','unknown','superseded')),
 queued_at timestamptz not null default now(),attempted_at timestamptz,finished_at timestamptz
);
do $$
declare t text;
begin
 foreach t in array array['gate','operators','partners','bookings','notes','allocations','mail'] loop
  execute format('alter table workshop_finance.%I enable row level security',t);
  execute format('revoke all on workshop_finance.%I from public,anon,authenticated',t);
 end loop;
end $$;

create function public.workshop_finance_command(capability text,op text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,workshop_finance as $$
declare
 u uuid:=auth.uid(); b bookings; partner_row partners; ev text; pay jsonb; amount bigint; total bigint;
begin
 if not exists(select 1 from gate where key_hash=sha256(convert_to(capability,'UTF8'))) then
  raise insufficient_privilege;
 end if;
 -- Guest calls require the server's verified invitation MAC. Mail workers are server-only.
 if op not in ('guest','offer','claim','finish','next_read','scheduled_sync','scheduled_hold') and not exists(
  select 1 from operators o join public.profiles a on a.id=o.user_id
  where o.user_id=u and a.is_active is true and a.role::text in ('admin','founder')
 ) then raise insufficient_privilege; end if;
 if op='next_read' then
  select * into b from bookings where state='invoiced' and provider_org=p->>'org'
   order by last_attempt nulls first,id limit 1 for update skip locked;
  if not found then return '{}'::jsonb;end if;
  update bookings set last_attempt=clock_timestamp() where id=b.id returning * into b;
  return to_jsonb(b);
 elsif op='authorize' then return '{}'::jsonb;
 elsif op='list' then
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from
   (select a.*,
    (select jsonb_agg(to_jsonb(n) order by created_at desc) from notes n where n.partner=a.id) notes,
    (select jsonb_agg(to_jsonb(w)||jsonb_build_object(
      'mail',(select jsonb_agg(to_jsonb(m) order by queued_at) from mail m where m.booking=w.id),
      'payments',(select jsonb_agg(to_jsonb(l) order by paid_day) from allocations l where l.booking=w.id)
    ) order by w.created_at desc) from bookings w where w.partner=a.id) bookings
    from partners a) r),'[]'::jsonb);
 elsif op='partner' then
  insert into partners(name,email,created_by) values(trim(p->>'name'),lower(trim(p->>'email')),u);
 elsif op='note' then
  insert into notes(partner,author,body) values((p->>'partner')::uuid,u,p->>'body');
 elsif op='suppress' then
  update partners set enabled=false where id=(p->>'partner')::uuid;
 elsif op='invite' then
  select * into strict partner_row from partners where id=(p->>'partner')::uuid and enabled for update;
  insert into bookings(partner,title,day,quantity,created_by) values(partner_row.id,trim(p->>'title'),(p->>'day')::date,(p->>'quantity')::int,u) returning * into b;
  ev:='invited';
 else
  select * into strict b from bookings where id=(p->>'id')::uuid for update;
  select * into strict partner_row from partners where id=b.partner for update;
  if op in ('scheduled_sync','scheduled_hold') then
   if b.state<>'invoiced' or b.last_attempt is distinct from (p->>'attempt')::timestamptz or b.last_attempt is null
    then raise invalid_parameter_value;end if;
   op:=case when op='scheduled_sync' then 'sync' else 'hold' end;
  end if;
  if op in ('offer','guest') and b.state='invited' and partner_row.enabled and b.expires>now() then
   if op='guest' then return jsonb_build_object('org',partner_row.name,'title',b.title,'day',b.day,'count',b.quantity); end if;
   amount:=(p->>'cents')::bigint;
   if amount is null or p->>'kind' is null then raise invalid_parameter_value; end if;
   update bookings set unit_cents=amount,kind=p->>'kind',offered_at=now(),state='pending',
    total_cents=amount*case when p->>'kind'='rate' then quantity else 1 end where id=b.id;
   ev:='received';
  elsif op in ('approved','declined') and b.state='pending' and b.total_cents=(p->>'total')::bigint then
   update mail set state='superseded',finished_at=now() where booking=b.id and event='received' and state='queued';
   update bookings set state=op,decided_by=u,decided_at=now() where id=b.id;
   ev:=op;
  elsif op='sign' and b.state='approved' and b.total_cents=(p->>'total')::bigint
   and length(trim(p->>'agreement'))>0 and length(trim(p->>'po'))>0 and p->>'customer' ~ '^0cu[A-Za-z0-9]+$'
   and p->>'issued' is not null and p->>'due' is not null then
   update bookings set state='signed',signed_ref=trim(p->>'agreement'),po_ref=trim(p->>'po'),signed_by=u,signed_at=now(),
    customer=p->>'customer',issue_day=(p->>'issued')::date,due_day=(p->>'due')::date where id=b.id;
  elsif op='complete' and b.signed_at is not null and b.day<=current_date and b.completed_at is null then
   update bookings set completed_at=now(),completed_by=u where id=b.id;
   ev:='completed';
  elsif op='reserve' and b.state='signed' and b.total_cents=(p->>'total')::bigint and p->>'org' ~ '^008[A-Za-z0-9]+$' then
   update bookings set state='issuing',provider_org=p->>'org',issued_by=u,attempted_at=now() where id=b.id returning * into b;
   return to_jsonb(b);
  elsif op='read' and b.state in ('issuing','invoiced') then return to_jsonb(b);
  elsif op='hold' and b.state in ('issuing','invoiced') then
   update bookings set sync_hold=true where id=b.id;
  elsif op='sync' and b.state in ('issuing','invoiced') and b.provider_org=p->>'org'
   and p->>'invoice' ~ '^00e[A-Za-z0-9]+$' and (b.invoice is null or b.invoice=p->>'invoice') then
   -- No manual payment path. A missing/reversed allocation holds the whole snapshot.
   if jsonb_typeof(p->'payments') is distinct from 'array' then raise invalid_parameter_value; end if;
   total:=0;
   for pay in select value from jsonb_array_elements(p->'payments') loop
    insert into allocations(payment_id,booking,cents,paid_day)
     values(pay->>'id',b.id,(pay->>'cents')::bigint,(pay->>'day')::date) on conflict do nothing;
    if not exists(select 1 from allocations where payment_id=pay->>'id' and booking=b.id
      and cents=(pay->>'cents')::bigint and paid_day=(pay->>'day')::date) then raise invalid_parameter_value;end if;
    total:=total+(pay->>'cents')::bigint;
   end loop;
   if p->>'scheduled' is null or total<>(select coalesce(sum(cents),0) from allocations where booking=b.id)
    or b.total_cents-total is distinct from (p->>'due')::bigint
    or (select count(distinct value->>'id') from jsonb_array_elements(p->'payments'))<>jsonb_array_length(p->'payments')
    then raise invalid_parameter_value;end if;
   update bookings set state='invoiced',last_attempt=clock_timestamp(),invoice=p->>'invoice',paid_cents=total,
    scheduled_cents=(p->>'scheduled')::bigint,last_sync=now(),sync_hold=false where id=b.id;
  elsif op='claim' and partner_row.enabled then
   update mail set state='sending',attempted_at=now() where booking=b.id and event=p->>'event' and state='queued'
    and (event<>'invited' or (b.state='invited' and b.expires>now()))
    and (event<>'received' or b.state='pending')
    and not exists(select 1 from mail prior where prior.booking=b.id and prior.event='received'
      and prior.state in ('sending','unknown') and p->>'event' in ('approved','declined'));
   if not found then raise invalid_parameter_value;end if;
   if p->>'event'='invited' then update bookings set expires=now()+interval '7 days' where id=b.id;end if;
   return jsonb_build_object('org',partner_row.name,'email',partner_row.email,'title',b.title,'date',b.day,'count',b.quantity);
  elsif op='finish' and p->>'result' in ('accepted','unknown') then
   update mail set state=p->>'result',finished_at=now() where booking=b.id and event=p->>'event' and state='sending';
   if not found then raise invalid_parameter_value;end if;
  else raise invalid_parameter_value;end if;
 end if;
 if ev is not null then insert into mail(booking,event) values(b.id,ev);end if;
 return jsonb_build_object('id',b.id,'event',ev);
end $$;
revoke all on function public.workshop_finance_command(text,text,jsonb) from public;
grant execute on function public.workshop_finance_command(text,text,jsonb) to anon,authenticated;
