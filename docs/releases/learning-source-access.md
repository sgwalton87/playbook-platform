# Mission 2 | Learning sources and course access

15 December 2026 · Playbook OS Engineering · [Database](../DATABASE.md) · [Release process](../RELEASE_PROCESS.md)

## Purpose

Compare the returning user's course data, work and Scholar Record with database enforcement. Keep account ownership distinct from permission to save work or download a private record. This change adds no role, policy, grant or migration.

| Resource | Signed-in account | Onboarded learner | Different owner |
|---|---|---|---|
| Personal A–G progress, badges and credentials | Own rows | Own rows | Hidden |
| Published course information and credential | Own credential, without evidence | Same | No other credential |
| Scholar Record learning download | Denied without learner authority | Own projected fields and source IDs | Denied |
| Saving module work through the API or database command | Denied without learner authority | Saved against the session identity | No owner parameter |
| Direct edits to credentials and badges | Denied | Denied | Denied |

Removing learner onboarding suspends saves and downloads. The existing personal source tables still allow an authenticated account to see its own data. This is a different permission from downloading a Scholar Record. The test makes that distinction visible. A–G owner edits, support relationships and consent for disclosure require their own contracts. No changes to those contracts are implied.

## Review and verification

- Run `npm test -- tests/unit/learning tests/unit/permissions tests/unit/application-workspace/learning-export.test.ts`. Check that provider failures never echo a private diagnostic and that the learner receives guidance on blocked saves.
- Run Isolated Profile Recovery QA against the proposed commit. [Signed-in checks](../../tests/acceptance/helpers/assertLearningSources.ts) use only the existing localhost synthetic workflow. They compare the same session across catalog, lesson, export and direct database calls for all returning roles. They also test withdrawal and restoration for learners, record ownership, prohibited raw writes, and an unchanged database after denied saves.
- The fixture writes a temporary local course, peer account, sample A–G progress, credentials and badges. The credential trigger may generate local notification rows. No actual completion or reward is requested. Never run this fixture against a hosted environment.
- Course catalog and detail responses use the existing private, no-store helper. Course detail omits the unused credential evidence field. The dedicated certificates page is unchanged. A rejected save now returns 403 for permission failures and 404 for missing modules. Validation errors remain 400.

## Rollback

Revert the change and rerun isolated checks. Reverting would restore the previous response fields and error details. Preserve private caching and error handling in any replacement. There is no database rollback.
