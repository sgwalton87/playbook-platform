# Trusted Scholar browser evidence

Owner — Playbook release engineering
Updated December 22, 2026

The [disposable runner](../../scripts/qa/run-trusted-scholar.mjs) verifies that the
[Scholar journey](../../tests/acceptance/trusted-local-scholar.spec.ts) produced results
for its checked-out commit and current attempt. It passes a fresh identifier to the
browser process and checks the returned identifier before accepting any steps.

The browser stage requires a successful process exit and a complete set of expected
results. Missing or unreadable evidence fails the stage. The report retains statuses
from a matching partial attempt for diagnosis and omits free-form step details.
This runner supplies no PBOS activation authority. It requires activation to remain
blocked and every other step to pass. A successful rehearsal cannot certify the role
or authorize a release.

Run `npx --no-install vitest run tests/unit/platform/trusted-scholar-receipt.test.ts`
for the offline checks. This does not dispatch the [browser workflow](../../.github/workflows/platform-qa.yml).
