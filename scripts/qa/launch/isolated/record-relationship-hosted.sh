#!/usr/bin/env bash
# Opt-in only: existing reviewed disposable local Supabase workflow, never accepts a connection string.
set -Eeuo pipefail
# Emit stage identifiers only, never command strings, connection URLs or dumps.
stage=workflow-context
trap 'printf "T03 restore guard failed: %s\n" "$stage" >&2' ERR
umask 077
test "${GITHUB_ACTIONS:-}" = true
stage=dispatch-event
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
stage=disposable-source-url
test "${LOCAL_DATABASE_URL:-}" = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
stage=exact-checkout
test "${GITHUB_SHA:-}" = "$(git rev-parse HEAD)"
stage=runner-temp
test -n "${RUNNER_TEMP:-}"
stage=run-identity
[[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]{1,18}$ ]]
[[ "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]{1,6}$ ]]
mode="${1:-}"
files="scripts/qa/launch/isolated"
case "$mode" in
 seed)
  stage=seed-fixture
  psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-seed.sql"
  ;;
 restore)
  stage=seeded-record-count
  test "$(psql "$LOCAL_DATABASE_URL" -X -Aqt -v ON_ERROR_STOP=1 -c "select count(*) from public.playbook_records where id::text like 'f03c0000-%'")" = 3
  # The published local port belongs to this exact Supabase CLI project.
  # The Supabase application postgres login is deliberately not a superuser;
  # preserve ownership by restoring through the disposable container's
  # existing privileged local socket, not by granting postgres more rights.
  container=supabase_db_playbook-platform-local
  stage=source-container-running
  test "$(docker inspect --format '{{.State.Running}}' "$container")" = true
  stage=source-container-port
  docker inspect --format '{{range (index .NetworkSettings.Ports "5432/tcp")}}{{println .HostPort}}{{end}}' "$container" | grep -Fxq 54322
  privileged() {
    docker exec -i --user postgres "$container" "$@" --host=/var/run/postgresql --port=5432 --username=supabase_admin --no-password
  }
  admin_sql() {
    privileged psql -X -v ON_ERROR_STOP=1 "$@"
  }
  stage=source-admin-role
  test "$(admin_sql -Aqt --dbname=postgres -c "select current_user = 'supabase_admin' and rolsuper from pg_roles where rolname=current_user")" = t
  # Bind the container socket to the seeded source used by the ordinary checks.
  # Count + snapshot compare before any privileged mutation or backup.
  stage=source-image-identity
  image_id="$(docker inspect --format '{{.Image}}' "$container")"
  [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]]
  # Use a second network-disabled container with the exact already-local image.
  # No ports, volume mounts or network access; never pull another image.
  target_name="pbos_t03_restore_${GITHUB_RUN_ID}_${GITHUB_RUN_ATTEMPT}"
  target_socket=/tmp/pbos-t03-target/socket
  bootstrap_role=supabase_admin
  stage=private-restore-temp
  tmp="$(mktemp -d "$RUNNER_TEMP/t03-restore.XXXXXX")"
  target_id=""
  cleanup() {
    rc=$?
    if [[ -n "$target_id" ]]; then
      docker rm -f -v "$target_id" >/dev/null || rc=1
      if docker inspect "$target_id" >/dev/null 2>&1; then rc=1; fi
    fi
    rm -rf -- "$tmp" || rc=1
    exit "$rc"
  }
  trap cleanup EXIT
  target_exec() {
    docker exec -i --user postgres "$target_id" "$@"
  }
  target_admin() {
    target_exec psql -X -v ON_ERROR_STOP=1 --host="$target_socket" --port=55431 --username="$bootstrap_role" --no-password "$@"
  }
  target_user() {
    target_exec psql -X -v ON_ERROR_STOP=1 --host="$target_socket" --port=55431 --username=postgres --no-password "$@"
  }
  # The snapshot projection accepts the seeded state: receipt rows and
  # invalidations may legitimately be absent before the public commands run.
  stage=pre-mutation-source-digest
  pre_mutation_source="$(psql "$LOCAL_DATABASE_URL" -X -Aqt -v ON_ERROR_STOP=1 -f "$files/record-relationship-snapshot.sql")"
  [[ "$pre_mutation_source" =~ ^[0-9a-f]{64}$ ]]
  stage=source-connection-parity
  test "$pre_mutation_source" = "$(admin_sql -Aqt --dbname=postgres -c "set role postgres" -f /dev/stdin < "$files/record-relationship-snapshot.sql")"
  printf 'T03 source connection parity passed\n'
  stage=fixture-exercise
  psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-exercise.sql"
  stage=source-fixture-readback
  psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$files/record-relationship-check.sql"
  stage=post-mutation-source-digest
  post_mutation_source="$(psql "$LOCAL_DATABASE_URL" -X -Aqt -v ON_ERROR_STOP=1 -f "$files/record-relationship-snapshot.sql")"
  [[ "$post_mutation_source" =~ ^[0-9a-f]{64}$ ]]
  test "$pre_mutation_source" != "$post_mutation_source"
  stage=source-ownership-digest
  source_catalog="$(admin_sql -Aqt --dbname=postgres -f /dev/stdin < "$files/record-relationship-ownership.sql")"
  [[ "$source_catalog" =~ ^[0-9a-f]{64}$ ]]
  stage=source-backup
  privileged pg_dumpall --roles-only --no-role-passwords > "$tmp/roles.sql"
  privileged pg_dump --format=custom --dbname=postgres > "$tmp/source.dump"
  test -s "$tmp/roles.sql" && test -s "$tmp/source.dump"
  # pg_cron requires extension creation in cron.database_name=postgres.
  # Restore the original database name in a completely separate server.
  # Cron jobs stay inactive; no external network and no network listener.
  if docker inspect "$target_name" >/dev/null 2>&1; then
    echo "T03 target name already exists; refusing to mutate it" >&2; exit 1
  fi
  stage=isolated-target-create
  target_id="$(docker create --pull never --name "$target_name" --network none --user postgres \
    --entrypoint bash "$image_id" -ceu '
      umask 077
      mkdir -p /tmp/pbos-t03-target/data /tmp/pbos-t03-target/socket
      initdb -D /tmp/pbos-t03-target/data -U supabase_admin -A trust --no-locale --encoding=UTF8 >/dev/null
      exec postgres -D /tmp/pbos-t03-target/data -c listen_addresses="" -c port=55431 \
        -c unix_socket_directories=/tmp/pbos-t03-target/socket \
        -c shared_preload_libraries=pg_cron -c cron.database_name=postgres -c cron.launch_active_jobs=off -c wal_level=logical
    ')"
  [[ "$target_id" =~ ^[0-9a-f]{64}$ ]]
  stage=target-isolation
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$target_id")" = none
  test "$(docker inspect --format '{{.Image}}' "$target_id")" = "$image_id"
  test -z "$(docker inspect --format '{{range .Mounts}}{{if eq .Type "bind"}}{{println .Destination}}{{end}}{{end}}' "$target_id")"
  stage=isolated-target-start
  docker start "$target_id" >/dev/null
  ready=0
  for ((i=0;i<60;i++)); do
    if target_admin -Aqt --dbname=template1 -c "select current_user = 'supabase_admin' and current_setting('listen_addresses') = '' and current_setting('cron.launch_active_jobs') = 'off'" 2>/dev/null | grep -Fxq t; then
      ready=1; break
    fi
    sleep 1
  done
  stage=target-readiness
  test "$ready" = 1
  # initdb's sole custom role is the exact source bootstrap superuser. Replay
  # all role attributes and membership statements as that existing grantor;
  # omit only its one literal CREATE statement to avoid the collision.
  stage=restore-roles
  test "$(grep -Fxc 'CREATE ROLE supabase_admin;' "$tmp/roles.sql")" = 1
  awk '$0 != "CREATE ROLE supabase_admin;"' "$tmp/roles.sql" \
    | target_admin --dbname=template1 -f /dev/stdin >/dev/null
  stage=target-bootstrap-database
  target_admin --dbname=template1 -c "drop database postgres with (force)" >/dev/null
  stage=target-database-restore
  target_exec pg_restore --exit-on-error --create --dbname=template1 \
    --host="$target_socket" --port=55431 --username=supabase_admin --no-password < "$tmp/source.dump"
  stage=target-catalog-read
  restored_catalog="$(target_admin -Aqt --dbname=postgres -f /dev/stdin < "$files/record-relationship-ownership.sql")"
  [[ "$restored_catalog" =~ ^[0-9a-f]{64}$ ]]
  stage=target-ownership-parity
  if [[ "$source_catalog" != "$restored_catalog" ]]; then
    # Retain the strict failure. Compare only hashes in the private cleanup directory.
    printf 'T03 catalog mismatch: source=%s target=%s\n' "$source_catalog" "$restored_catalog"
    python3 "$files/catalog_delta.py" > "$tmp/catalog.sql"
    admin_sql -Aqt --dbname=postgres -f /dev/stdin < "$tmp/catalog.sql" > "$tmp/source.facts"
    target_admin -Aqt --dbname=postgres -f /dev/stdin < "$tmp/catalog.sql" > "$tmp/target.facts"
    python3 "$files/catalog_delta.py" "$tmp/source.facts" "$tmp/target.facts"
  fi
  test "$source_catalog" = "$restored_catalog"
  printf 'T03 restored ownership and ACL parity: source=%s restored=%s\n' "$source_catalog" "$restored_catalog"
  stage=target-fixture-readback
  target_user --dbname=postgres -f /dev/stdin < "$files/record-relationship-check.sql"
  stage=target-record-parity
  restored_target="$(target_user -Aqt --dbname=postgres -f /dev/stdin < "$files/record-relationship-snapshot.sql")"
  [[ "$restored_target" =~ ^[0-9a-f]{64}$ ]]
  test "$post_mutation_source" = "$restored_target"
  printf 'T03 historical Record and support restore scope passed: candidate=%s pre_mutation_source=%s post_mutation_source=%s restored_target=%s\n' "$GITHUB_SHA" "$pre_mutation_source" "$post_mutation_source" "$restored_target"
  ;;
 *) echo "Expected seed or restore" >&2; exit 2;;
esac
