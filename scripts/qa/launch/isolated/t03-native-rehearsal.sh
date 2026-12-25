#!/usr/bin/env bash
# No-cost native PostgreSQL 17 rehearsal. Provider-owned auth/storage schema
# and functions below are synthetic; not Supabase service or hosted acceptance.
# Dependencies: PostgreSQL 17 server/client, pg_cron extension, Node, Python 3/PyYAML.
# Use an isolated machine with two unused high localhost ports, no external data.
set -euo pipefail
umask 077
mode="${1:-}"
[[ "$mode" = fresh || "$mode" = legacy ]] || { echo "usage: $0 fresh|legacy" >&2; exit 2; }
repo=$(cd "$(dirname "$0")/../../../.."; pwd)
files=$repo/scripts/qa/launch/isolated
src_port="${T03_NATIVE_SOURCE_PORT:-55433}"
dst_port="${T03_NATIVE_TARGET_PORT:-55435}"
[[ "$src_port" =~ ^5[0-9]{4}$ && "$dst_port" =~ ^5[0-9]{4}$ && "$src_port" != "$dst_port" ]] || exit 2
[[ "$src_port" -ge 55000 && "$dst_port" -ge 55000 ]] || exit 2
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSFILE PGOPTIONS PGPASSWORD
export PGHOST=127.0.0.1 PGPORT="$src_port" PGDATABASE=postgres PGUSER=postgres
work=$(mktemp -d)
source_started=0
target_started=0
cleanup() {
  rc=$?
  if [[ "$target_started" = 1 ]]; then pg_ctl -D "$work/target" -m fast stop >/dev/null 2>&1 || rc=1; fi
  if [[ "$source_started" = 1 ]]; then pg_ctl -D "$work/source" -m fast stop >/dev/null 2>&1 || rc=1; fi
  rm -rf "$work" || rc=1
  exit "$rc"
}
trap cleanup EXIT
init_args=()
[[ -z "${PG_SHARE_DIR:-}" ]] || init_args=(-L "$PG_SHARE_DIR")
start_cluster() {
  local path=$1 port=$2
  initdb -D "$path" "${init_args[@]}" -U supabase_admin --auth=trust --no-locale -E UTF8 >/dev/null
  pg_ctl -D "$path" -l "$path/server.log" -o "-p $port -h 127.0.0.1 -c unix_socket_directories='' -c shared_preload_libraries=pg_cron -c cron.launch_active_jobs=off -c cron.database_name=postgres -c wal_level=logical" start >/dev/null
}
postgres --version | grep -E 'PostgreSQL\) 17\.'
start_cluster "$work/source" "$src_port"
source_started=1
psql -U supabase_admin -X -v ON_ERROR_STOP=1 -f "$files/t03-native-bootstrap.sql" >"$work/bootstrap.log" 2>&1 || { tail -20 "$work/bootstrap.log"; exit 1; }
export RUNNER_TEMP=$work
export LOCAL_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$src_port/postgres"
mkdir -p "$work/staged/supabase" "$work/staged/scripts"
cp -a "$repo/supabase/migrations" "$repo/supabase/tests" "$work/staged/supabase/"
cp -a "$repo/scripts/qa" "$repo/scripts/pbos" "$work/staged/scripts/"
# Execute the actual checked-in legacy stage/upgrade blocks. Translate only
# the fixture's literal localhost port; no provider action or data.
python3 - "$repo/.github/workflows/database-certification.yml" "$work" "$src_port" <<'PY'
import sys
from pathlib import Path
import yaml
data=yaml.safe_load(Path(sys.argv[1]).read_text())
steps=data['jobs']['certify-local-database']['steps']
for step in steps:
    n=step.get('name','')
    key=next((k for k in ['Stage the legacy','Upgrade the disposable','Upgrade credential','Replay record and media','Confirm record dependencies','Prove failed database'] if n.startswith(k)),None)
    if key:
        Path(sys.argv[2],key.split()[0]+'-'+key.split()[1]+'.sh').write_text(step['run'].replace('127.0.0.1:54322','127.0.0.1:'+sys.argv[3]))
PY
cd "$work/staged"
if [[ "$mode" = legacy ]]; then bash "$work/Stage-the.sh"; fi
node scripts/pbos/prepare-local-supabase-migrations.mjs >"$work/normalize.log"
n=0
for f in supabase/migrations/*.sql; do
  n=$((n+1))
  if ! psql -X -v ON_ERROR_STOP=1 -f "$f" >>"$work/migrations.log" 2>&1; then
    echo "FAILED migration $n $f"; tail -25 "$work/migrations.log"; exit 1
  fi
done
printf 'NATIVE %s initial migration files: %s\n' "$mode" "$n"
psql -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-seed.sql" >/dev/null
if [[ "$mode" = legacy ]]; then
  for step in Upgrade-the Upgrade-credential Replay-record; do
    bash "$work/$step.sh" >"$work/$step.log" 2>&1 || { tail -30 "$work/$step.log"; exit 1; }
    printf 'PASS %s\n' "$step"
  done
fi
for step in Confirm-record Prove-failed; do
  bash "$work/$step.sh" >"$work/$step.log" 2>&1 || { tail -30 "$work/$step.log"; exit 1; }
  printf 'PASS %s\n' "$step"
done
pass=0; fail=0
# Exact workflow-referenced SQL preflight files (deduplicated), excluding the
# deliberate failure canary which is separately required by Prove-failed.
for test in $(sed -n 's/.* -f \(supabase\/tests\/[^ ]*\.sql\)$/\1/p' "$repo/.github/workflows/database-certification.yml" | sort -u); do
  [[ "$test" == *certification_failure_canary.sql ]] && continue
  if psql -X -v ON_ERROR_STOP=1 -f "$test" >"$work/$(basename "$test").log" 2>&1; then
    echo "PASS $test"; pass=$((pass+1))
  else
    echo "FAIL $test"; tail -8 "$work/$(basename "$test").log"; fail=$((fail+1))
  fi
done
printf 'NATIVE %s preflights: %s passed %s failed\n' "$mode" "$pass" "$fail"
test "$fail" = 0
pre=$(psql -Aqt -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-snapshot.sql")
psql -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-exercise.sql" >/dev/null
psql -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-check.sql" >/dev/null
post=$(psql -Aqt -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-snapshot.sql")
test "$pre" != "$post"
# Non-default source database ACL is deliberately part of the synthetic proof.
psql -U supabase_admin -v ON_ERROR_STOP=1 -X -c "grant connect on database postgres to authenticated" >/dev/null
src_acl=$(psql -U supabase_admin -Aqt -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-ownership.sql")
pg_dumpall --roles-only --no-role-passwords -U supabase_admin >"$work/roles.sql"
pg_dump --format=custom -U supabase_admin -f "$work/source.dump"
test -s "$work/source.dump"
start_cluster "$work/target" "$dst_port"
target_started=1
# Supabase admin is intentionally the original local cluster's bootstrap role.
test "$(grep -Fxc 'CREATE ROLE supabase_admin;' "$work/roles.sql")" = 1
awk '$0 != "CREATE ROLE supabase_admin;"' "$work/roles.sql" | PGPORT="$dst_port" psql -U supabase_admin -d template1 -v ON_ERROR_STOP=1 -X >/dev/null
# Only the newly initialized synthetic target; pg_cron launcher may connect to postgres.
PGPORT="$dst_port" psql -U supabase_admin -d template1 -v ON_ERROR_STOP=1 -X -c 'drop database postgres with (force)' >/dev/null
PGPORT="$dst_port" pg_restore --create --exit-on-error -U supabase_admin -d template1 "$work/source.dump" >"$work/restore.log" 2>&1 || { tail -25 "$work/restore.log"; exit 1; }
PGPORT="$dst_port" psql -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-check.sql" >/dev/null
dst_acl=$(PGPORT="$dst_port" psql -U supabase_admin -Aqt -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-ownership.sql")
restored=$(PGPORT="$dst_port" psql -Aqt -v ON_ERROR_STOP=1 -X -f "$files/record-relationship-snapshot.sql")
printf 'NATIVE %s owner/ACL/extension source=%s restored=%s\n' "$mode" "$src_acl" "$dst_acl"
printf 'NATIVE %s Record pre=%s post=%s restored=%s\n' "$mode" "$pre" "$post" "$restored"
test "$post" = "$restored"
test "$src_acl" = "$dst_acl"
printf 'NATIVE %s FULL CHAIN RESTORE PASS (synthetic provider, actual PostgreSQL)\n' "$mode"
