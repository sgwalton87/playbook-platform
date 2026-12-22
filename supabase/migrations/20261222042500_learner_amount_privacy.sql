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
  primary key (owner_id,amount_id,relationship_id,recipient_id),
  foreign key (owner_id,amount_id) references private.learner_amounts(owner_id,id),
  check (owner_id <> recipient_id)
);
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
  owner_id=(select auth.uid()) and expires_at > statement_timestamp()
  and private.amount_pair_allowed(owner_id,recipient_id,relationship_id)
);
create policy "Owner can withdraw even after a block" on private.learner_amount_consent
for delete to authenticated using (owner_id=(select auth.uid()));
create policy "Owner or current recipient sees consent" on private.learner_amount_consent
for select to authenticated using (
  owner_id=(select auth.uid()) or (
    recipient_id=(select auth.uid()) and expires_at > statement_timestamp()
    and private.amount_pair_allowed(owner_id,recipient_id,relationship_id)
  )
);
create policy "Private unless explicitly shared" on private.learner_amounts
for select to authenticated using (
  owner_id=(select auth.uid()) or exists (
    select 1 from private.learner_amount_consent c
    where c.amount_id=learner_amounts.id and c.owner_id=learner_amounts.owner_id
      and c.recipient_id=(select auth.uid()) and c.expires_at > statement_timestamp()
  )
);
