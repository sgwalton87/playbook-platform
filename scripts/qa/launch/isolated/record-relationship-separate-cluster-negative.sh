#!/usr/bin/env bash
# Local synthetic PostgreSQL restore with pg_cron, using two dedicated
# loopback-only clusters. This is not proof of a hosted Supabase container.
set -euo pipefail
umask 077
work="$(mktemp -d)"
source_port=55431
target_port=55432
started_source=0
started_target=0
cleanup() {
  rc=$?
  if [[ "$started_target" = 1 ]]; then pg_ctl -D "$work/target" -m fast stop >/dev/null || rc=1; fi
  if [[ "$started_source" = 1 ]]; then pg_ctl -D "$work/source" -m fast stop >/dev/null || rc=1; fi
  rm -rf "$work" || rc=1
  exit "$rc"
}
trap cleanup EXIT
for kind in source target; do
  user=supabase_admin; port="$source_port"
  if [[ "$kind" = target ]]; then user=supabase_admin; port="$target_port"; fi
  initdb -D "$work/$kind" ${PG_SHARE_DIR:+-L "$PG_SHARE_DIR"} -U "$user" -A trust --no-locale >/dev/null
  pg_ctl -D "$work/$kind" -l "$work/$kind.log" -o "-h 127.0.0.1 -p $port -k '' -c shared_preload_libraries=pg_cron -c cron.database_name=postgres -c cron.launch_active_jobs=off -c wal_level=logical" start >/dev/null
  if [[ "$kind" = target ]]; then started_target=1; else started_source=1; fi
done
src(){ psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$source_port" -U supabase_admin "$@"; }
dst(){ psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$target_port" -U "$1" "${@:2}"; }
src -d postgres <<'SQL'
create role postgres login nosuperuser createdb;
create role anon;
create role authenticated;
grant authenticated to postgres;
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
grant connect on database postgres to authenticated;
alter default privileges for role postgres in schema private grant select on tables to authenticated;
insert into private.records values (1,null);
create extension pg_cron;
SQL
pg_dumpall --roles-only --no-role-passwords -h 127.0.0.1 -p "$source_port" -U supabase_admin > "$work/roles.sql"
pg_dump --format=custom --dbname=postgres -h 127.0.0.1 -p "$source_port" -U supabase_admin > "$work/source.dump"
test "$(grep -Fxc 'CREATE ROLE supabase_admin;' "$work/roles.sql")" = 1
awk '$0 != "CREATE ROLE supabase_admin;"' "$work/roles.sql" | dst supabase_admin -d template1 -f /dev/stdin >/dev/null
dst supabase_admin -d template1 -c 'drop database postgres with (force)' >/dev/null
pg_restore --exit-on-error --create --dbname=template1 -h 127.0.0.1 -p "$target_port" -U supabase_admin "$work/source.dump"
catalog="$(dirname "$0")/record-relationship-ownership.sql"
src -d postgres -Aqt -f "$catalog" > "$work/src.digest"
dst supabase_admin -d postgres -Aqt -f "$catalog" > "$work/dst.digest"
if ! diff -u "$work/src.digest" "$work/dst.digest"; then
  # Show synthetic catalog difference only for this local fixture.
  sed 's/^select encode(sha256.*from facts;/select tag,value from facts order by tag,value;/' "$catalog" > "$work/catalog.sql"
  src -d postgres -Aqt -f "$work/catalog.sql" > "$work/src.catalog"
  dst supabase_admin -d postgres -Aqt -f "$work/catalog.sql" > "$work/dst.catalog"
  diff -u "$work/src.catalog" "$work/dst.catalog" || :
  exit 1
fi
test "$(dst supabase_admin -d postgres -Aqt -c "select count(*) from pg_extension where extname='pg_cron'")" = 1
test "$(dst supabase_admin -d postgres -Aqt -c "select current_setting('cron.launch_active_jobs')")" = off
test "$(dst supabase_admin -d postgres -Aqt -c 'select count(*) from private.records')" = 1
test "$(dst supabase_admin -d postgres -Aqt -c "select rolsuper from pg_roles where rolname='postgres'")" = f
printf 'Separate actual PostgreSQL cluster restore with pg_cron, ACL and role parity passed: %s\n' "$(cat "$work/src.digest")"
