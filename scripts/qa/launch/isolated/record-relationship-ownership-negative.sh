#!/usr/bin/env bash
# Local test only. Start and destroy a dedicated synthetic cluster. Requires
# PostgreSQL client/server binaries and free loopback port 55431.
set -euo pipefail
umask 077
work="$(mktemp -d)"
data="$work/data"
port=55431
started=0
cleanup() {
  rc=$?
  if [[ "$started" = 1 ]]; then pg_ctl -D "$data" -m fast stop >/dev/null || rc=1; fi
  rm -rf "$work" || rc=1
  exit "$rc"
}
trap cleanup EXIT
mkdir "$data"
initdb -D "$data" ${PG_SHARE_DIR:+-L "$PG_SHARE_DIR"} -U supabase_admin -A trust --no-locale >/dev/null
pg_ctl -D "$data" -l "$work/server.log" -o "-h 127.0.0.1 -p $port -k ''" start >/dev/null
started=1
sql() { psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$port" -U supabase_admin -d "$1" "${@:2}"; }
sql postgres <<'SQL'
create role postgres login nosuperuser createdb;
create role anon;
create role authenticated;
create database ownership_source template template0 owner postgres;
create database ownership_target template template0 owner postgres;
SQL
sql ownership_source <<'SQL'
create schema auth authorization supabase_admin;
create schema private authorization postgres;
create table private.records(id int primary key, subject uuid);
alter table private.records owner to postgres;
alter table private.records enable row level security;
create policy own on private.records for select to authenticated using(subject is not null);
grant usage on schema private to authenticated;
grant select on table private.records to authenticated;
grant update(id) on private.records to authenticated;
create function private.marker() returns int language sql security definer as 'select 1';
revoke all on function private.marker() from public;
grant execute on function private.marker() to authenticated;
alter default privileges for role postgres in schema private grant select on tables to authenticated;
insert into private.records values (1,null);
SQL
pg_dump -h 127.0.0.1 -p "$port" -U supabase_admin -Fc --dbname=ownership_source --file="$work/source.dump"
# Actual pg_restore reproduces the hosted ownership failure.
if pg_restore -h 127.0.0.1 -p "$port" -U postgres --exit-on-error --single-transaction --dbname=ownership_target "$work/source.dump" >"$work/failure.txt" 2>&1; then
  echo 'Unexpected unprivileged owner restore success' >&2; exit 1
fi
grep -F 'must be able to SET ROLE "supabase_admin"' "$work/failure.txt"
pg_restore -h 127.0.0.1 -p "$port" -U supabase_admin --exit-on-error --single-transaction --dbname=ownership_target "$work/source.dump"
catalog="$(dirname "$0")/record-relationship-ownership.sql"
digest(){ sql "$1" -Aqt -f "$catalog"; }
source="$(digest ownership_source)"
restored="$(digest ownership_target)"
[[ "$source" =~ ^[0-9a-f]{64}$ ]]
test "$source" = "$restored"
test "$(sql ownership_target -Aqt -c 'select count(*) from private.records')" = 1
checks=3
for change in \
 'alter database ownership_target owner to supabase_admin' \
 'alter schema auth owner to postgres' \
 'revoke select on table private.records from authenticated' \
 'alter table private.records disable row level security' \
 'grant execute on function private.marker() to anon' \
 'revoke update(id) on private.records from authenticated' \
 'alter default privileges for role postgres in schema private revoke select on tables from authenticated' \
 'alter policy own on private.records using(true)' \
 'alter table private.records alter column subject set default gen_random_uuid()' \
 'alter table private.records add constraint different_check check(id > 0)'
do
  modified="$(sql ownership_target -Aqt -c "begin; $change" -f "$catalog" -c 'rollback')"
  [[ "$modified" =~ ^[0-9a-f]{64}$ ]]
  test "$modified" != "$source"
  test "$(digest ownership_target)" = "$source"
  checks=$((checks+2))
done
test "$(sql postgres -Aqt -c "select rolsuper from pg_roles where rolname='postgres'")" = f
checks=$((checks+1))
printf 'Isolated actual pg_dump/pg_restore ownership proof: %s checks, source=%s restored=%s\n' "$checks" "$source" "$restored"
