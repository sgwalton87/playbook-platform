-- Private immutable practice snapshots. No public endpoint or runtime grants.
create table private.learner_amounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  amount_cents bigint not null check (amount_cents >= 0),
  unique (owner_id,id)
);
create table private.learner_amount_consent (
  owner_id uuid not null,
  amount_id uuid not null,
  relationship_id uuid not null references public.support_relationships(id),
  recipient_id uuid not null references public.profiles(id),
  expires_at timestamptz not null check (isfinite(expires_at)),
  id uuid primary key default gen_random_uuid(),
  revoked_at timestamptz,
  foreign key (owner_id,amount_id) references private.learner_amounts(owner_id,id),
  check (owner_id <> recipient_id)
);
create unique index learner_amount_current on private.learner_amount_consent(owner_id,amount_id,relationship_id,recipient_id)
  where revoked_at is null;
create index learner_amount_recipient on private.learner_amount_consent(recipient_id,amount_id);
alter table private.learner_amounts enable row level security;
alter table private.learner_amount_consent enable row level security;
revoke all on private.learner_amounts, private.learner_amount_consent from public, anon, authenticated, service_role;

-- A support relationship alone conveys no amount. Bind both identities and
-- the original relationship. Check blocks and activation again on each read.
create function private.amount_pair_allowed(learner uuid, recipient uuid, link uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() in (learner,recipient) and exists (
    select 1 from public.support_relationships r
    join public.profiles s on s.id=r.scholar_id
    join public.profiles p on p.id=r.supporter_id
    where r.id=link and r.scholar_id=learner and r.supporter_id=recipient
      and r.status='active' and r.ended_at is null
      and s.is_active is true and p.is_active is true
      and s.role::text in ('scholar','scholar_athlete','scholar-athlete')
      and ((r.relationship='parent_guardian' and p.role::text='family')
        or (r.relationship='mentor' and p.role::text='mentor'))
      and not private.user_block_exists(learner,recipient)
  );
$$;
revoke all on function private.amount_pair_allowed(uuid,uuid,uuid) from public, anon, authenticated, service_role;
create policy "Owner grants one snapshot" on private.learner_amount_consent
for insert to authenticated with check (
  owner_id=(select auth.uid()) and revoked_at is null and expires_at > statement_timestamp()
  and private.amount_pair_allowed(owner_id,recipient_id,relationship_id)
);
create policy "Owner can withdraw even after a block" on private.learner_amount_consent
for delete to authenticated using (owner_id=(select auth.uid()));
create policy "Owner or current recipient sees consent" on private.learner_amount_consent
for select to authenticated using (
  owner_id=(select auth.uid()) or (
    recipient_id=(select auth.uid()) and revoked_at is null and expires_at > statement_timestamp()
    and private.amount_pair_allowed(owner_id,recipient_id,relationship_id)
  )
);
create policy "Private unless explicitly shared" on private.learner_amounts
for select to authenticated using (
  owner_id=(select auth.uid()) or exists (
    select 1 from private.learner_amount_consent c
    where c.amount_id=learner_amounts.id and c.owner_id=learner_amounts.owner_id
      and c.recipient_id=(select auth.uid()) and c.revoked_at is null and c.expires_at > statement_timestamp()
  )
);

-- Serialize grants and blocks in either direction. The default READ COMMITTED
-- snapshot for each statement in this volatile function sees a waiting writer.
create function private.guard_learner_consent() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  a uuid;
  b uuid;
begin
  if tg_table_schema='public' then
    a:=new.blocker_id;
    b:=new.blocked_user_id;
  else
    a:=new.owner_id;
    b:=new.recipient_id;
    if a is distinct from auth.uid() then raise insufficient_privilege; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fin05:'||least(a,b)::text||greatest(a,b)::text,0));
  if tg_table_schema='public' then
    update private.learner_amount_consent
    set revoked_at=clock_timestamp()
    where revoked_at is null and ((owner_id=a and recipient_id=b) or (owner_id=b and recipient_id=a));
  elsif private.user_block_exists(a,b) then
    raise insufficient_privilege;
  end if;
  return new;
end $$;
revoke all on function private.guard_learner_consent() from public,anon,authenticated,service_role;
create trigger lock_amount_consent before insert on private.learner_amount_consent
  for each row execute function private.guard_learner_consent();
create trigger revoke_amount_consent after insert or update of blocker_id,blocked_user_id on public.user_blocks
  for each row execute function private.guard_learner_consent();

-- Record decisions without amounts, names, email addresses or block direction.
create table private.learner_consent_events (
  id uuid primary key default gen_random_uuid(),
  consent_id uuid not null,
  action text not null check(action in ('grant','withdraw','invalidate')),
  recorded_at timestamptz not null default clock_timestamp()
);
create index learner_consent_history on private.learner_consent_events(consent_id,recorded_at);
alter table private.learner_consent_events enable row level security;
revoke all on private.learner_consent_events from public,anon,authenticated,service_role;
create function private.record_learner_consent() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.learner_consent_events(consent_id,action)
  values(case when tg_op='DELETE' then old.id else new.id end,
         case tg_op when 'INSERT' then 'grant' when 'DELETE' then 'withdraw' else 'invalidate' end);
  return null;
end $$;
revoke all on function private.record_learner_consent() from public,anon,authenticated,service_role;
create trigger audit_amount_consent after insert or delete or update of revoked_at on private.learner_amount_consent
  for each row execute function private.record_learner_consent();
