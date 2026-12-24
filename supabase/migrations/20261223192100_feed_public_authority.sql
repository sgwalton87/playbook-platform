-- Isolated candidate only. No client, service role or migration can infer
-- a decision from an editable birthday, a profile publication or a Record.
create table private.feed_public_authority (
  decision_id uuid primary key,
  actor uuid not null references public.profiles(id) on delete cascade,
  actor_role text not null check (actor_role in ('scholar','scholar-athlete','transition-youth')),
  age_band text not null check (age_band in ('minor','adult')),
  verified_at timestamptz not null,
  public_scope_verified_at timestamptz not null,
  public_consent_at timestamptz not null,
  valid_until timestamptz not null check (isfinite(valid_until)),
  revoked_at timestamptz
);
create unique index feed_public_authority_current on private.feed_public_authority(actor) where revoked_at is null;
create table private.feed_public_bindings (
  post_id uuid primary key references public.feed_posts(id) on delete cascade,
  decision_id uuid not null references private.feed_public_authority(decision_id) on delete cascade
);
create index feed_public_by_decision on private.feed_public_bindings(decision_id);
alter table private.feed_public_authority enable row level security;
alter table private.feed_public_bindings enable row level security;
revoke all on private.feed_public_authority, private.feed_public_bindings from public, anon, authenticated, service_role;

create function private.current_feed_public_decision(person uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select a.decision_id
  from private.feed_public_authority a join public.profiles p on p.id=a.actor
  where a.actor=person and p.is_active is true and p.onboarding_completed is true
    and a.actor_role=coalesce(p.profile_mode::text,p.role::text)
    and a.age_band='adult' and a.verified_at <= statement_timestamp()
    and a.public_scope_verified_at <= statement_timestamp()
    and a.public_consent_at <= statement_timestamp()
    and a.valid_until > statement_timestamp() and a.revoked_at is null
$$;
revoke all on function private.current_feed_public_decision(uuid) from public, anon, authenticated, service_role;

create function private.can_publish_feed_publicly()
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.feed_writer_active() is true
    and private.current_feed_public_decision(auth.uid()) is not null
$$;
create function public.can_publish_feed_publicly()
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.can_publish_feed_publicly() $$;
revoke all on function private.can_publish_feed_publicly(), public.can_publish_feed_publicly()
  from public, anon, authenticated, service_role;
grant execute on function private.can_publish_feed_publicly(), public.can_publish_feed_publicly() to authenticated;

alter table public.feed_posts alter column visibility set default 'private';
create policy feed_story_explicit_audience on public.feed_posts
as restrictive for insert to authenticated
with check (visibility='private' or (visibility='public' and (select private.can_publish_feed_publicly())));
create policy feed_asset_public_authority on storage.objects
as restrictive for insert to authenticated
with check (bucket_id not in ('story-images','story-videos') or (select private.can_publish_feed_publicly()));

-- Associate each new public post with this particular decision. Renewing
-- authorization must never silently republish a withdrawn post.
create function private.bind_feed_public_decision()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare decision uuid;
begin
  decision := private.current_feed_public_decision(new.user_id);
  if decision is null or new.user_id is distinct from auth.uid() or not private.feed_writer_active() then
    raise insufficient_privilege;
  end if;
  insert into private.feed_public_bindings(post_id,decision_id) values(new.id,decision);
  return new;
end;
$$;
revoke all on function private.bind_feed_public_decision() from public, anon, authenticated, service_role;
create trigger bind_feed_public_decision after insert on public.feed_posts
for each row when (new.visibility='public') execute function private.bind_feed_public_decision();

create function private.feed_public_binding_current(story uuid, author_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from private.feed_public_bindings b
    where b.post_id=story and b.decision_id=private.current_feed_public_decision(author_id))
$$;
revoke all on function private.feed_public_binding_current(uuid,uuid) from public;
grant execute on function private.feed_public_binding_current(uuid,uuid) to anon,authenticated;
create policy feed_public_require_current_binding on public.feed_posts
as restrictive for select to anon
using (visibility='public' and private.feed_public_binding_current(id,user_id));
create policy feed_signed_in_require_current_binding on public.feed_posts
as restrictive for select to authenticated
using (
  (user_id=(select auth.uid()) and (select private.has_active_feed_session()))
  or (visibility='public' and private.feed_public_binding_current(id,user_id))
);
