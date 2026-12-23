# Private exports and recovery QA
Playbook Engineering · 2026-12-22

On a disposable runner the test uses separate signed-in sessions to check private downloads and revocation. A missing optional album store leaves the media count absent. Errors on an existing store still fail the read. The original resolver grants and owner restrictions apply. Reapply the prior resolver from 202608160069 to roll back this migration.

The Auth exercise uses the runner's self-hosted Auth image, enables breach checks there and restores the prior container. It does not change managed Supabase. Keep live release blocked until the deployed provider meets the same requirements. No real account deletion, email delivery, processor action or production release is authorized by these tests.

On a fresh database the export routes require both a missing-table response and database confirmation before omitting the optional activities source. A permission error, stale schema cache or unavailable confirmation still blocks export. Apply migrations before routes. Revert routes before removing the presence check.

The privacy owner authorized #513 for isolated testing only. The storage exercise uses a random private bucket and simulated records for access, content, shares, processors, backups and identity. It checks readback and peer preservation, rejects missing receipts and models a restore with an in-memory suppression list. It cannot verify external processor deletion, backup expiry or durable restore suppression. Use no real identities or files. The #513 reconciliation code is pinned to 71a4574e636cefa47b0847c54471f706bf6fc169.

## How to interpret the two-learner checks

Playbook Engineering · December 22, 2026

The [isolated workflow](../../.github/workflows/portable-recovery.yml) runs on the designated QA branch. Before recovery changes the second learner's sessions, the [logout check](../../scripts/audits/global-logout.mjs) calls the same global logout helper as the application. It requires two owner sessions before logout and zero afterward, one peer session throughout, both identities and profiles retained, and a successful peer identity read. Anonymous export denial is checked separately. No session identifiers are collected. This checks provider state on the disposable stack only.

The [export check](../../scripts/audits/portable-scope.mjs) checks the Record and learning JSON shapes and matches the exact badge IDs and names to the owner's fixture rows. Matching a learner name alone cannot establish completeness. The [source comparison](../../scripts/audits/export-reconciliation.mjs) then matches every occurrence and field against a separate SQL read. It checks the active summary, undeleted achievements, optional activities, A–G requirements, visible credentials and eligible badges. Learning downloads contain only the last three collections. Only an actual missing activity table permits an empty source fallback. Generated export time is checked for validity separately. The storage simulation does not attest to managed backup expiry or processor action.

The focused Vitest checks use fictional data and a simulated Auth callback. Only a successful two-learner workflow run at the reviewed revision can establish the disposable provider result. Neither result grants production or privacy approval.

## Offline checks and evidence limits

Run the following from the repository root with the locked tools installed.

    python3 -B -m unittest scripts.qa.launch.test_provider scripts.qa.launch.test_disposition
    node_modules/.bin/vitest run --maxWorkers=1 scripts/audits/portable-scope.test.mjs scripts/audits/export-reconciliation.test.mjs

The route tests use an in-memory PostgreSQL fixture, a local query adapter and simulated sign-in. They apply the repository credential visibility migration and cross the page boundary for each collection. They do not measure hosted authentication, PDF accuracy or records outside these JSON contracts.

The [disposition verifier](../../scripts/qa/launch/check_disposition.py) reads a redacted JSON object with inventory and report keys. Use the synthetic fixtures in test_disposition.py for shape. Bind each report item using digest(item) as its inventory reference. Use opaque reference digests only. For documented never_copied stores, expiry and both restore fields must be null. Never commit provider correspondence, account identifiers or real records.

    python3 -B -m scripts.qa.launch.check_disposition REVISION PROJECT_DIGEST CASE_DIGEST YYYY-MM-DD < redacted.json

The inspector always holds release. Exit 2 reports a completed inspection and exit 1 indicates invalid input. A complete shape cannot establish authenticity or confirm disposal. Independent review must match the underlying records, scope, dates and processor inventory. The workflow only tests the inspector with synthetic evidence. Keep project termination terms separate from individual requests on an active project.
