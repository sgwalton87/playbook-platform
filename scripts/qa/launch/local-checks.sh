#!/usr/bin/env bash
# Source this file in a subshell before local validation, including native Git hooks.
# Deliberately contains no Git write or dispatch.
set -eu
test -f scripts/qa/launch/manifest.json
for config in .env .env.local .env.test .env.test.local .env.production .env.production.local; do
  if test -e "$config"; then echo "Use a disposable checkout without environment files." >&2; exit 1; fi
done
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
export NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-inert-browser-fixture
export NEXT_TELEMETRY_DISABLED=1 VITEST_MAX_WORKERS=2 M19_BROWSER_PROOF=1
export M19_CHROMIUM_PATH="${M19_CHROMIUM_PATH:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
if ! test -x "$M19_CHROMIUM_PATH"; then echo "Local Chrome executable required for Compass proof." >&2; exit 1; fi
