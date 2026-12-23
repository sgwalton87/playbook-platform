#!/usr/bin/env bash
set -euo pipefail
# Run only the artifact helpers from the adjacent harness, never its hosted steps.
base=$(cd "$(dirname "$0")" && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
export RUNNER_TEMP="$d/runner"
mkdir -p "$RUNNER_TEMP"
sed -n '/^function digest_build()/,/^function restore_build()/p' "$base/t01-isolated.sh" | sed '$d' > "$d/helpers"
sed -n '/^function restore_build()/,/^}/p' "$base/t01-isolated.sh" >> "$d/helpers"
source "$d/helpers"
function isolated() { "$@"; }
for p in previous candidate; do
  mkdir -p "$d/$p/.next/"{server,static}
  cd "$d/$p"
  echo "$p" > .next/BUILD_ID
  echo "$p" > '.next/server/saved page.html'
  echo "$p" > .next/static/bundle.js
  pin_build "$p"
done
for p in previous candidate previous candidate; do
  cd "$d/$p"
  restore_build "$p"
  test "$(cat .next/BUILD_ID)" = "$p"
  test "$(cat '.next/server/saved page.html')" = "$p"
  test ! -e .next/server/cache
  echo changed > '.next/server/saved page.html'
  touch .next/server/cache
done
chmod u+w "$RUNNER_TEMP/candidate.tar"
echo damage >> "$RUNNER_TEMP/candidate.tar"
if restore_build candidate; then exit 1; fi
test -f .next/server/cache
cd "$d/previous"
chmod u+w "$RUNNER_TEMP/previous.hash"
echo wrong > "$RUNNER_TEMP/previous.hash"
if restore_build previous; then exit 1; fi
echo 'PASS four fresh restores, corrupt archive and wrong restored hash rejected'
