-- Keep the claim timeline with its achievement. Identifiers last only as long
-- as their own profiles, including during verifier removal by FK cascade.
create index record_claim_actor_idx on private.record_claim_events(actor) where actor is not null;
create index record_claim_verifier_idx on private.record_claim_events(reported_verifier) where reported_verifier is not null;

update private.record_claim_events e set actor = null
where actor is not null and not exists (select 1 from public.profiles p where p.id=e.actor);
update private.record_claim_events e set reported_verifier = null
where reported_verifier is not null and not exists (select 1 from public.profiles p where p.id=e.reported_verifier);

alter table private.record_claim_events
  add constraint record_claim_actor_profile foreign key (actor) references public.profiles(id) on delete set null,
  add constraint record_claim_verifier_profile foreign key (reported_verifier) references public.profiles(id) on delete set null;

-- The observer can insert OLD.verified_by after profiles has already removed
-- that verifier. Preserve the withdrawal, but never reintroduce that ID.
create function private.limit_record_claim_identity() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.actor is not null then
    select id into new.actor from public.profiles where id = new.actor for key share;
  end if;
  if new.reported_verifier is not null then
    select id into new.reported_verifier from public.profiles where id = new.reported_verifier for key share;
  end if;
  return new;
end $$;
revoke all on function private.limit_record_claim_identity() from public, anon, authenticated;
create trigger limit_record_claim_identity before insert on private.record_claim_events
for each row execute function private.limit_record_claim_identity();
