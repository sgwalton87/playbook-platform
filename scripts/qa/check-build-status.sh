#!/usr/bin/env bash
# Exercise the build wrapper without running Next or contacting a service.
set -eu
cd "$(dirname "$0")/../.."
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cat >"$fixture/npm" <<'NPM'
#!/usr/bin/env bash
set -eu
[[ "$#" -eq 2 && "$1" == run && "$2" == build ]] || exit 97
printf 'called\n' >>"$PROBE"
exit "$EXPECTED"
NPM
chmod +x "$fixture/npm"
for expected in 0 1 42 137; do
  result=0
  : >"$fixture/calls"
  PATH="$fixture:$PATH" PROBE="$fixture/calls" EXPECTED="$expected" bash scripts/build.sh >"$fixture/output" || result=$?
  [[ "$(cat "$fixture/calls")" == called && "$result" == "$expected" ]] || {
    echo "Build result $expected became $result" >&2
    exit 1
  }
  if [[ "$expected" == 0 ]]; then
    grep -q 'BUILD PASSED' "$fixture/output"
  else
    grep -q 'BUILD FAILED' "$fixture/output"
  fi
  echo "Preserved build status $expected"
done
