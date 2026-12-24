#!/usr/bin/env bash
set -Eeuo pipefail
trap 'echo "T01 stopped at line $LINENO"' ERR
python3 -I "$GITHUB_WORKSPACE/harness/scripts/qa/t01_release.py" preflight
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_EVENT_NAME" = push
test "$GITHUB_REF" = refs/heads/qa/combined-559-dec22
test "$GITHUB_RUN_ATTEMPT" = 1
test "$(git -C candidate rev-parse HEAD)" = "$CANDIDATE"
test "$(git -C previous rev-parse HEAD)" = "$PREVIOUS"
test "$(git -C candidate rev-parse HEAD^{tree})" = 65883e2e2450321c870d37209f148455f31ab6ff
test "$(git -C previous rev-parse HEAD^{tree})" = f2b60b72ed57b879fc17d4f1f23f56b08a9311a2
printf 'Frozen %s rollback %s\n' "$CANDIDATE" "$PREVIOUS"
for path in candidate previous; do
  test "$(git -C "$path" rev-parse HEAD:lib/supabase/publicConfig.ts)" = cb54b1e6a671774b285dddf0b2a436d0cad09798
  test -z "$(git -C "$path" status --porcelain)"
  test "$(find "$path" -maxdepth 1 -name '.env*' ! -name .env.example | wc -l)" = 0
done
test "$(git -C candidate rev-parse HEAD:supabase/migrations)" = 0e8407b3bc35dad49a051eb331894718dc896fc0
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import {assertLocalSyntheticAuthTarget as guard} from './candidate/tests/acceptance/helpers/assertLocalSyntheticAuthTarget.mjs';
const local={PLAYWRIGHT_BASE_URL:'http://127.0.0.1:3000', NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321', PBOS_ALLOW_SYNTHETIC_AUTH_WRITE:'YES'};
guard(local);
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const {CANDIDATE, GITHUB_SHA, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, RUNNER_TEMP} = process.env;
for (const sha of [CANDIDATE,GITHUB_SHA]) assert.match(sha,/^[a-f0-9]{40}$/);
assert.match(GITHUB_RUN_ID,/^[1-9][0-9]*$/);
assert.equal(GITHUB_RUN_ATTEMPT,'1');
const identity={candidate:CANDIDATE,harness:GITHUB_SHA,run:GITHUB_RUN_ID,attempt:1};
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const target_denials = {};
// Only measure this dry-run fixture. No credentials, network or database access.
function denial(name, overrides) {
  const input={...local,...overrides};
  const journal=[];
  const snapshot=()=>hash([identity,name,input,journal]);
  const before=snapshot();
  assert.throws(()=>{
    guard(input);
    journal.push('would-write');
  }, {message:'Synthetic auth writes require explicit approval and localhost application/database targets.'});
  const after=snapshot();
  assert.equal(before,after);
  assert.equal(journal.length,0);
  target_denials[name]={denied:true,writes:journal.length,before,after,proof:hash([identity,name,before,after,'denied'])};
}
const app='PLAYWRIGHT_BASE_URL', db='NEXT_PUBLIC_SUPABASE_URL';
denial('missing_config',{[db]:undefined});
denial('missing_application',{[app]:undefined});
denial('missing_permission',{PBOS_ALLOW_SYNTHETIC_AUTH_WRITE:undefined});
for (const key of [app,db]) {
  const suffix=key===app?'':'_database';
  denial('unapproved_target'+suffix,{[key]:'https://example.invalid'});
  denial('production_identity'+suffix,{[key]:'https://app.playbookseriesinc.org'});
  denial('invalid_localhost'+suffix,{[key]:'http://localhost.invalid'});
}
const negative_checks=Object.keys(target_denials).length;
assert.equal(negative_checks,9);
writeFileSync(RUNNER_TEMP+'/t01-denials.json',JSON.stringify({
  ...identity,scope:'pre-start synthetic guard only',negative_checks,target_denials
}),{flag:'wx',mode:0o600});
console.log('PASS nine dry denials before startup, no target contacted');
NODE
stack="$RUNNER_TEMP/t01-stack"
mkdir -p "$stack/supabase"
cp -R candidate/supabase/{config.toml,migrations} "$stack/supabase/"
project="t01-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
sed -i "s/^project_id = .*/project_id = \"$project\"/" "$stack/supabase/config.toml"
cd "$stack"
python3 - <<'PY'
import tomllib, pathlib
c=tomllib.loads(pathlib.Path('supabase/config.toml').read_text())
assert c['api']['port']==54321 and c['db']['port']==54322
assert c['auth']['site_url']=='http://127.0.0.1:3000'
assert 'smtp' not in c['auth']['email'] and c['auth']['email']['enable_confirmations']
assert c['local_smtp']['port']==54324 and c['local_smtp']['enabled']
assert c['storage']['enabled'] and c['auth']['enabled']
assert len(list(pathlib.Path('supabase/migrations').glob('*.sql')))==232
PY
node "$GITHUB_WORKSPACE/candidate/scripts/pbos/prepare-local-supabase-migrations.mjs" > "$RUNNER_TEMP/normalize.log"
find supabase/migrations -name '*.sql' -print0 | sort -z | xargs -0 sha256sum | sha256sum
for fw in iptables ip6tables; do
  sudo "$fw" -I OUTPUT 1 ! -o lo -p tcp -m multiport --dports 25,465,587,2525 -j REJECT
done
sudo iptables -I DOCKER-USER 1 -p tcp -m multiport --dports 25,465,587,2525 -j REJECT
supabase start > "$RUNNER_TEMP/start.log" 2>&1 || {
  grep -oE 'SQLSTATE [0-9A-Z]{5}|Applying migration [a-z0-9_]+\.sql|failed to pull|not healthy' "$RUNNER_TEMP/start.log" | tail -3
  exit 1
}
# Deny new connections from the stack to the outside. Allow local replies.
dev=$(ip -4 route show default | awk 'NR==1{print $5}')
test -n "$dev"
sudo iptables -I DOCKER-USER 1 -o "$dev" -m conntrack --ctstate NEW -j REJECT
sudo iptables -C DOCKER-USER -o "$dev" -m conntrack --ctstate NEW -j REJECT
if test -n "$(ip -6 route show default)"; then sudo ip6tables -I FORWARD 1 -m conntrack --ctstate NEW -j REJECT; fi
api="$(supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\([^"]*\)"$/\1/p')"
test "$api" = http://127.0.0.1:54321
printf "%s\n" "$api" > "$RUNNER_TEMP/t01-target"
anon=$(supabase status -o env 2>/dev/null | sed -n 's/^ANON_KEY="\([^"]*\)"$/\1/p')
test "${#anon}" -gt 10
echo "::add-mask::$anon"
function empty_stack() {
  test "$(docker exec "supabase_db_$project" psql -U postgres -d postgres -Atc 'select count(*) from auth.users')" = 0
  curl -fsS --max-time 8 http://127.0.0.1:54324/api/v1/messages | jq -e '.total==0' >/dev/null
  curl -fsS --max-time 8 -H "apikey: $anon" http://127.0.0.1:54321/auth/v1/health >/dev/null
  test "$(docker inspect -f '{{.State.Running}}' "supabase_storage_$project")" = true
}
empty_stack
echo 'PASS isolated Auth, database, storage and empty mail sink'
cd "$GITHUB_WORKSPACE"
sudo useradd --create-home --shell /bin/bash t01app
uid=$(id -u t01app)
for fw in iptables ip6tables; do
  sudo "$fw" -I OUTPUT 1 -m owner --uid-owner "$uid" ! -o lo -j REJECT
  sudo "$fw" -C OUTPUT -m owner --uid-owner "$uid" ! -o lo -j REJECT
done
# Dependencies are fetched with lifecycle scripts disabled. Only the confined
# account runs application code. Never pass through runner credentials.
work=$(mktemp -d /tmp/t01-app.XXXXXX)
sudo chown t01app "$work"
sudo chmod 755 "$work"
for path in previous candidate; do
  (cd "$path" && npm ci --ignore-scripts --no-audit --no-fund > "$RUNNER_TEMP/$path-install.log" 2>&1)
  sudo mv "$path" "$work/$path"
  sudo chown -R t01app "$work/$path"
done
cd "$work"
nodebin=$(command -v node)
# Node from setup-node lives outside the workspace on the hosted image.
app_path="$(dirname "$nodebin"):/usr/local/bin:/usr/bin:/bin"
function isolated() {
  sudo -u t01app env -i PATH="$app_path" HOME=/home/t01app CI=1 NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY="$anon" \
    VERCEL_GIT_COMMIT_SHA="$sha" "$@"
}
# The runner owns the archive. The application account receives only a stream.
function digest_build() {
  test -s .next/BUILD_ID && test -d .next/static && test -d .next/server || return 1
  find .next -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1
}

function pin_build() {
  local slot=$1 archive="$RUNNER_TEMP/$1.tar"
  test ! -e "$archive" || return 1
  digest_build > "$RUNNER_TEMP/$slot.hash" || return 1
  isolated tar -cf - .next > "$archive" || return 1
  sha256sum "$archive" > "$archive.sha256" || return 1
  chmod 400 "$archive" "$archive.sha256" "$RUNNER_TEMP/$slot.hash"
}

function restore_build() {
  local slot=$1 archive="$RUNNER_TEMP/$1.tar" before expected saved
  echo "Checking archived $slot before restore"
  sha256sum -c --status "$archive.sha256" || return 1
  expected=$(cat "$RUNNER_TEMP/$slot.hash") || return 1
  test -n "$expected" || return 1
  before=$(digest_build) || before=unreadable
  if test "$before" != "$expected"; then echo "$slot working copy differs from saved build"; fi
  saved=$(isolated mktemp -d .t01-used.XXXXXXXX) || return 1
  isolated mv .next "$saved/runtime" || return 1
  isolated tar -xf - < "$archive" || return 1
  test "$(digest_build)" = "$expected" || return 1
  echo "Verified restored $slot $expected"
}
for path in previous candidate; do
  sha="$CANDIDATE"
  if test "$path" = previous; then sha="$PREVIOUS"; fi
  cd "$work/$path"
  echo "Preparing $path at $sha"
  isolated npm run postinstall > "$RUNNER_TEMP/$path-post.log" 2>&1
  log="$RUNNER_TEMP/$path-build.log"
  isolated npm run build > "$log" 2>&1 || { grep -Eo 'Type error|Failed to compile|Build error occurred|Module not found' "$log" | tail -3; exit 1; }
  test -s .next/BUILD_ID
  if grep -Eiq 'canonical Playbook OS public project configuration|Playbook Supabase public environment variables are missing' "$log"; then exit 1; fi
  grep -rlF --include='*.js' 'http://127.0.0.1:54321' .next/static > /dev/null
  changes=$(isolated git status --porcelain)
  test -z "$changes"
  # Resolve the reviewed configuration with the same confined environment as the build.
  isolated node --experimental-strip-types --input-type=module -e '
    import {getPlaybookPublicSupabaseConfig} from "./lib/supabase/publicConfig.ts";
    const result = getPlaybookPublicSupabaseConfig();
    if (result.usingCanonicalFallback !== false || result.url !== "http://127.0.0.1:54321" ||
        result.publishableKey !== process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) process.exit(1);
    console.log(result.url);
  ' >> "$RUNNER_TEMP/t01-target"
  pin_build "$path"
  echo "$path build $(cat "$RUNNER_TEMP/$path.hash")"
  sha256sum "$log" | cut -d' ' -f1 | tee "$RUNNER_TEMP/$path.loghash"
done
test "$(cat "$RUNNER_TEMP/previous.hash")" != "$(cat "$RUNNER_TEMP/candidate.hash")"
function serve() {
  local path="$1"
  sha="$CANDIDATE"
  if test "$path" = previous; then sha="$PREVIOUS"; fi
  cd "$work/$path"
  restore_build "$path"
  isolated node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000 > "$RUNNER_TEMP/$path-server.log" 2>&1 &
  local worker=$!
  for i in {1..55}; do
    kill -0 "$worker"
    if curl --max-time 3 -fs http://127.0.0.1:3000/api/deployment > "$RUNNER_TEMP/rev"; then break; fi
    sleep 1
  done
  jq -e --arg sha "$sha" '.commit==$sha' "$RUNNER_TEMP/rev" >/dev/null
  test "$(curl -sS -o /dev/null --max-time 20 -w '%{http_code}' http://127.0.0.1:3000/login)" = 200
  test "$(curl -sS -o /dev/null --max-time 20 -w '%{http_code}' http://127.0.0.1:3000/api/record/export)" = 401
  sudo pkill -TERM -u "$uid" -f 'next-server|node_modules/next/dist/bin/next start'
  wait "$worker" || true
  if curl -s --max-time 3 http://127.0.0.1:3000/api/deployment >/dev/null; then exit 1; fi
  printf "%s\n" "$sha" >> "$RUNNER_TEMP/t01-restores"
  echo "PASS served $path $sha with login and anonymous export denial"
}
serve previous
serve candidate
serve previous
serve candidate
empty_stack
echo 'PASS application rollback and return on fixed disposable schema. No accounts or messages.'
