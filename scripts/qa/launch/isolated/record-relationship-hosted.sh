#!/usr/bin/env bash
# Opt-in only: existing reviewed disposable local Supabase workflow, never accepts a connection string.
set -euo pipefail
umask 077
test "${GITHUB_ACTIONS:-}" = true
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${LOCAL_DATABASE_URL:-}" = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
test "${GITHUB_SHA:-}" = "$(git rev-parse HEAD)"
test -n "${RUNNER_TEMP:-}"
[[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]{1,18}$ ]]
[[ "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]{1,6}$ ]]
mode="${1:-}"
files="scripts/qa/launch/isolated"
case "$mode" in
 seed)
  psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-seed.sql"
  ;;
 restore)
  test "$(psql "$LOCAL_DATABASE_URL" -X -Aqt -v ON_ERROR_STOP=1 -c "select count(*) from public.playbook_records where id::text like 'f03c0000-%'")" = 3
  tmp="$(mktemp -d "$RUNNER_TEMP/t03-restore.XXXXXX")"
  db="pbos_t03_${GITHUB_RUN_ID}_${GITHUB_RUN_ATTEMPT}"
  target="postgresql://postgres:postgres@127.0.0.1:54322/$db"
  created=0
  cleanup() {
    rc=$?
    if [[ "$created" = 1 ]]; then
      psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "drop database $db" >/dev/null || rc=1
    fi
    rm -rf -- "$tmp" || rc=1
    exit "$rc"
  }
  trap cleanup EXIT
  # The snapshot projection accepts the seeded state: receipt rows and
  # invalidations may legitimately be absent before the public commands run.
  pre_mutation_source="$(psql "$LOCAL_DATABASE_URL" -X -Aqt -v ON_ERROR_STOP=1 -f "$files/record-relationship-snapshot.sql")"
  [[ "$pre_mutation_source" =~ ^[0-9a-f]{64}$ ]]
  psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-exercise.sql"
  psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-check.sql"
  post_mutation_source="$(psql "$LOCAL_DATABASE_URL" -X -Aqt -v ON_ERROR_STOP=1 -f "$files/record-relationship-snapshot.sql")"
  [[ "$post_mutation_source" =~ ^[0-9a-f]{64}$ ]]
  test "$pre_mutation_source" != "$post_mutation_source"
  pg_dump --format=custom --file="$tmp/source.dump" "$LOCAL_DATABASE_URL"
  psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "create database $db template template0"
  created=1
  pg_restore --exit-on-error --single-transaction --dbname="$target" "$tmp/source.dump"
  psql "$target" -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-check.sql"
  restored_target="$(psql "$target" -X -Aqt -v ON_ERROR_STOP=1 -f "$files/record-relationship-snapshot.sql")"
  [[ "$restored_target" =~ ^[0-9a-f]{64}$ ]]
  test "$post_mutation_source" = "$restored_target"
  printf 'T03 historical Record and support restore scope passed: candidate=%s pre_mutation_source=%s post_mutation_source=%s restored_target=%s\n' "$GITHUB_SHA" "$pre_mutation_source" "$post_mutation_source" "$restored_target"
  ;;
 *) echo "Expected seed or restore" >&2; exit 2;;
esac
