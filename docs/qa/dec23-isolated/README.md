# December 23 isolated QA evidence

Playbook Release Engineering · December 23, 2026

[Local fingerprints](evidence.json) cover 200 selected readiness outputs, including failed, skipped, empty and partial logs. Test totals are individual observations with overlap. Local files containing raw output, account information, provider payloads, credentials, binaries and the mutable run database stay off GitHub. Check individual files with SHA-256. These observations confer no hosted or independent verdict.

## Source and scope

The [launch scripts](../../../scripts/qa/launch/) include the 32-case annex from local b0b03b69 with its pending CI and T01 archive checks, plus the role-binding checks from 9bcfb7e9. No new run has been opened. The manifest is the existing harness input. The December 23 Product Completion Map controls product scope. Preserve the single existing registry and never rebind a receipt to a different revision.

The [original T01 harness](https://github.com/sgwalton87/playbook-platform/tree/c636eff248cfe65090870c2265a0cac3aab9f17f/scripts/qa) remains separately pinned. To check the offline contracts, point HARNESS_QA at that checkout's scripts/qa directory. Use a disposable working directory with no service credentials. The role check reads the historical a66c3467 Git object. The Node migration test has a .node.mjs suffix to separate it from Vitest.

    PYTHONPATH="$HARNESS_QA" python3 -B -m unittest discover -s scripts/qa/launch -p 'test_*.py'
    node --test scripts/qa/launch/migration-history.node.mjs

Python discovery initially completed 91 tests and reported one import error. After correcting the package import the affected disposition module passed 19 tests. Node passed eight migration-history checks. These are offline contracts only.

## Reproducing observations

The [isolated scripts](../../../scripts/qa/launch/isolated/) were captured from local QA. Use the repository root and the locked dependencies from the matching source revision. Run one script at a time with Node. The browser checks require installed Chrome and use simulated transport. The SQL checks use in-memory fixtures. Historical fixture assumptions can change. Do not point them at an external database.

- Feed composition at 33d5122c checked both directions of blocking, withdrawal and renewal.
- At b44697c4 the open story and News entry disappeared at 24.275 and 24.783 seconds. The profile gallery and enlarged photo disappeared at 25.078 seconds. A paused range returned 404 with zero bytes after withdrawal. These are local observations only.
- At 83b3323d the supervisor switch and restored scholar view cleared stale DSR forms at 375 px with zero writes. Seven supervisor and four scholar checks initially failed on b44697c4. The corrected focused suite passed 29 tests. The first full push attempt had three 5-second timeouts, one skipped browser check and 2,186 passes. The push stopped. No timeouts or assertions were relaxed.

For future isolated local checks, source [local-checks.sh](../../../scripts/qa/launch/local-checks.sh) inside a subshell before running the existing commands. It sets the bounded worker count, requires local Chrome and enables Compass browser proof. It does not authorize any deployment or dispatch.

[Historical portfolio fixture sources](portfolio-history.md) retain their prior checkout assumptions. Consult [the review thread](https://github.com/sgwalton87/playbook-platform/pull/559) for subsequent validation of this package.
