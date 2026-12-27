#!/usr/bin/env bash
# Run from the repository root. Requires local PostgreSQL server and client tools.
set -euo pipefail
umask 077
if [[ ${1:-} != --clean-env ]]; then
  exec env -i PATH="$PATH" LC_ALL=C bash "$0" --clean-env
fi
scratch=$(mktemp -d /tmp/playbook-feed.XXXXXXXX)
export PGHOST="$scratch" PGUSER=fixture PGPORT=55993 PGDATABASE=postgres
cleanup() {
  if [[ -e "$scratch/db/postmaster.pid" ]]; then
    pg_ctl -D "$scratch/db" -m fast -w stop
  fi
  if [[ "$scratch" == /tmp/playbook-feed.???????? && ! -e "$scratch/db/postmaster.pid" ]]; then
    python3 -c 'import shutil,sys; shutil.rmtree(sys.argv[1])' "$scratch"
  fi
}
trap cleanup EXIT
initdb --no-locale --encoding=UTF8 --auth-local=trust --auth-host=reject -U fixture -D "$scratch/db" > "$scratch/init.log"
pg_ctl -D "$scratch/db" -l "$scratch/server.log" -o "-c listen_addresses='' -k $scratch -p $PGPORT" -w start
sql() { psql -XAtq -v ON_ERROR_STOP=1 -d "$1" "${@:2}"; }
[[ $(sql postgres -c "select current_setting('listen_addresses')='' and inet_server_addr() is null") == t ]]
sql postgres -c 'select version()'
pg_dump --version
createdb fixture
sql fixture <<'SQL'
create schema private;
create role anon; create role authenticated; create role service_role;
create table public.profiles(id uuid primary key, is_active boolean, is_admin boolean, onboarding_completed boolean, role text, profile_mode text);
create table private.feed_public_authority(actor uuid, revoked_at timestamptz);
SQL
# Isolate the original function and trigger from the adoption data update.
sed '/^-- Also deny/,$d' supabase/migrations/20261226222500_retire_feed_authority_on_account_change.sql | sql fixture
sql fixture -f supabase/migrations/20261226235500_stabilize_feed_authority_trigger.sql
pg_dump -Fc -d fixture -f "$scratch/test.dump"
createdb restored
pg_restore --exit-on-error -d restored "$scratch/test.dump"
for db in fixture restored; do
  sql "$db" -f scripts/qa/launch/isolated/record-relationship-ownership.sql > "$scratch/$db.hash"
  grep -Ex '[a-f0-9]{64}' "$scratch/$db.hash"
  sql "$db" <<'SQL'
begin;
do $$
declare
  a constant uuid := '00000000-0000-0000-0000-000000000001';
  b constant uuid := '00000000-0000-0000-0000-000000000002';
  field text;
  val text;
  previous text;
begin
  foreach field in array array['is_active','is_admin','onboarding_completed','role','profile_mode'] loop
    insert into public.profiles(id) values(a);
    previous := null;
    foreach val in array (case when field in ('role','profile_mode')
      then array['first','second',null] else array['true','false',null] end) loop
      insert into private.feed_public_authority values(a,null),(a,'2001-01-01 UTC'),(b,null);
      execute format('update public.profiles set %I = %I', field, field);
      if (select count(*) from private.feed_public_authority where actor=a and revoked_at is null) <> 1 then
        raise exception 'No-op retired authority for %', field;
      end if;
      execute format('update public.profiles set %I = %L', field, val);
      if (select count(*) from private.feed_public_authority where actor=a and revoked_at=statement_timestamp()) <> 1 then
        raise exception 'Missed transition for %', field;
      end if;
      execute format('update public.profiles set %I = %L', field, previous);
      if (select count(*) from private.feed_public_authority) <> 3
        or exists(select from private.feed_public_authority where actor=a and revoked_at is null)
        or not exists(select from private.feed_public_authority where actor=a and revoked_at='2001-01-01 UTC')
        or not exists(select from private.feed_public_authority where actor=b and revoked_at is null) then
        raise exception 'History, reactivation or other actor failure for %', field;
      end if;
      delete from private.feed_public_authority;
      execute format('update public.profiles set %I = %L', field, val);
      previous := val;
    end loop;
    delete from public.profiles;
  end loop;
end $$;
rollback;
SQL
  echo "$db passed 15 transition cases"
done
cmp "$scratch/fixture.hash" "$scratch/restored.hash"
echo 'Strict fixture catalog parity passed'
