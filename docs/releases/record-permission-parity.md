# Mission 2 | Scholar Record access

15 December 2026 · Playbook OS Engineering · [Database](../DATABASE.md) · [Release process](../RELEASE_PROCESS.md)

## Purpose

Verify that a returning user can read and correct only the permitted record. This covers part of ARCH-10. It does not certify other resource families or production.

The application checks the persisted profile mode first and falls back to role only on null. Onboarded learner checks accept exactly scholar, scholar-athlete or transition-youth and require a true onboarding flag. Signup can still translate input aliases. An alias stored on an existing profile now fails closed in these routes as it already does in the database. Investigate affected profiles before release. No profile rewrites, policy edits or grants accompany this change.

Summary, achievement list and learning download routes check eligibility again after querying. If eligibility has been withdrawn they withhold results with a private, non-cacheable 403. Separate reads cannot rule out a change after the final check. Summary writes retain the existing consent, owner, revision and request receipt checks in the database.

## Reproduction and limits

- Run `npm test -- tests/unit/application-workspace tests/unit/permissions tests/unit/auth`. The [predicate test](../../tests/unit/permissions/learner-parity.test.ts) executes the migrated SQL helper in PGlite and compares the application decision on roles, aliases, conflicts and incomplete onboarding. Route tests simulate revocation during a read.
- Run the existing **Isolated Profile Recovery QA** workflow against the PR. The [signed-in check](../../tests/acceptance/helpers/assertRecordPermissions.ts) uses only disposable localhost accounts after re-login. For all 15 roles it compares summary and achievement results with the same session under row security. It compares summary corrections with the RPC, checks replay, raw update denial and a second owner's record, and checks learning download status. Withdraw and restore onboarding for each eligible role without signing in again. Admin access is limited to fixtures and readback.
- Review the individual role results and failed steps before counting evidence. The download check does not certify direct access to each underlying learning table. Keep partner grants, other exports and unrelated resources open until their own read and write evidence is attached. Reuse this evidence for dependent missions only for the checks they share.

Rollback by reverting this change and re-running isolated checks. That restores the prior application behavior, including the access gaps. Keep affected routes unavailable if a regression requires rollback.
