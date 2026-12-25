#!/usr/bin/env bash
# Mock-only early guard failure regression. No external connection, process or
# container is created; all git, psql and docker calls are replaced by stubs.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/bin" "$work/temp"
cat > "$work/bin/git" <<'STUB'
#!/bin/bash
echo fictional-sha
STUB
cat > "$work/bin/psql" <<'STUB'
#!/bin/bash
case "$*" in
 *"select count(*)"*) [[ "$T03_FAIL" = seeded-record-count ]] && echo 2 || echo 3 ;;
 *record-relationship-snapshot.sql*) if [[ "$T03_FAIL" = pre-mutation-source-digest ]]; then echo invalid; else printf '%064d\n' 1; fi ;;
 *record-relationship-exercise.sql*) exit 1 ;;
 *) exit 23 ;;
esac
STUB
cat > "$work/bin/docker" <<'STUB'
#!/bin/bash
case "$*" in
 *State.Running*) [[ "$T03_FAIL" = source-container-running ]] && echo false || echo true ;;
 *NetworkSettings.Ports*) [[ "$T03_FAIL" = source-container-port ]] && echo 9999 || echo 54322 ;;
 *"select current_user"*) [[ "$T03_FAIL" = source-admin-role ]] && echo f || echo t ;;
 *".Image"*) if [[ "$T03_FAIL" = source-image-identity ]]; then echo invalid; else printf 'sha256:%064d\n' 2; fi ;;
 *"set role postgres"*) if [[ "$T03_FAIL" = source-connection-parity ]]; then printf '%064d\n' 3; else printf '%064d\n' 1; fi ;;
 *) exit 23 ;;
esac
STUB
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH"
export GITHUB_ACTIONS=true GITHUB_EVENT_NAME=workflow_dispatch
export LOCAL_DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
export GITHUB_SHA=fictional-sha GITHUB_RUN_ID=1 GITHUB_RUN_ATTEMPT=1 RUNNER_TEMP="$work/temp"
script=scripts/qa/launch/isolated/record-relationship-hosted.sh
if GITHUB_ACTIONS=false bash "$script" restore >"$work/context.log" 2>&1; then
  echo 'FAIL workflow-context'; exit 1
fi
grep -Fxq 'T03 restore guard failed: workflow-context' "$work/context.log"
echo 'PASS workflow-context'
for stage in seeded-record-count source-container-running source-container-port source-admin-role source-image-identity pre-mutation-source-digest source-connection-parity fixture-exercise; do
  if T03_FAIL="$stage" bash "$script" restore >"$work/failure.log" 2>&1; then
    echo "FAIL $stage"; exit 1
  fi
  grep -Fxq "T03 restore guard failed: $stage" "$work/failure.log"
  # No connection URL or synthetic digest from any failed guard is logged.
  if grep -Eq 'postgresql://|[0-9a-f]{64}' "$work/failure.log"; then
    echo "FAIL redaction $stage"; exit 1
  fi
  printf 'PASS %s\n' "$stage"
done
test -z "$(ls -A "$work/temp")"
echo 'PASS temp cleanup after early guard failures'
