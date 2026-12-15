-- Ephemeral workshops. No direct browser grants or raw learner IDs.
create table public.money_lab_rooms (
  id uuid primary key,
  host_id uuid not null references auth.users(id) on delete cascade,
  code_digest text unique not null,
  join_until timestamptz not null,
  expires_at timestamptz not null,
  revision integer not null default 0,
  payload jsonb not null,
  check (join_until <= expires_at and jsonb_typeof(payload) = 'object')
);
create index money_lab_expiry on public.money_lab_rooms(expires_at);
create index money_lab_owner on public.money_lab_rooms(host_id);
alter table public.money_lab_rooms enable row level security;
revoke all on public.money_lab_rooms from public, anon, authenticated;
grant select,insert,update,delete on public.money_lab_rooms to service_role;
