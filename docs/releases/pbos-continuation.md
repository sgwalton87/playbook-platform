# PBOS continuation during review

15 December 2026 · Playbook Platform Engineering

This read-only check helps the existing coordinator find independent work when the [morning queue](../../.github/workflows/pbos-queue.yml) is idle. It runs no project scripts from a pull request and creates no branches. An open review reserves its files, including renamed paths. Approval alone never completes a dependency.

## Operator procedure

1. From reviewed main with authenticated GitHub CLI and Node, run `node --test scripts/pbos/continuation.test.mjs` and `node scripts/pbos/continuation.mjs`. Inspect the base SHA, pending reviews, active workers, held tasks and next candidate. The ordered catalog limits selection to four independent Morning Review improvements. This is separate from a general mission completion decision.
2. Treat a failed read, pause, live worker or empty result as a stop. A changing GitHub inventory can produce a temporary count mismatch. Recheck from scratch. The snapshot never grants a lease or authority. Check prior work under other branch names and confirm the gap still exists before claiming the task. Do not use an unreviewed branch as an executable source.
3. Recheck the exact base, diff, prerequisites and fresh inventory before publishing. Claim only the returned branch using create-only semantics. Stop on a collision or an unexpected path. Never force an update. Existing or historical topic branches require manual reconciliation. Keep sensitive access, merge and deployment under their existing controls.
4. In the [staff morning review](staff-morning-review.md), keep requested work separate from reviews, builds, merged changes and live releases. To prove overlap compare the pending review's creation and review events against an independent head's GitHub build step timestamps. A successful planning run alone is insufficient.

Pause the continuation task to stop its hourly checks. Disabling the morning queue also stops new selection. Revert this helper and its tests together if needed. No migration, provider credentials or deployment are involved.
