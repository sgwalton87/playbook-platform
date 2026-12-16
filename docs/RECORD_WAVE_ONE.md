# Scholar Record work for delivery plan rows 1–9

This is one draft change across nine missions. Each remains 🟡 in progress.
The changes were authored by Codex. The PBOS scheduler did not run.

| # | Mission | Implemented and locally exercised | Remaining before closure |
|---|---|---|---|
| 1 | PHASE-01 | Record listens for sign-out and account changes. A late identity response cannot restore the previous form. | Run the identity checklist including verification, recovery, expired links and reload in a browser. |
| 2 | ARCH-10 | Owner, unrelated Scholar and mentor coverage for the summary route and database fixture. | Compare all roles and resources on the full migrated schema. The API test uses a mocked session and query client. |
| 3 | ARCH-02 | Compass receives course and goal titles. Résumé also receives selected identity, education and achievement fields. Private nested objects are dropped. | Adopt projections at live engine boundaries and exercise relationship revocation there. The adapter assumes authorized input. |
| 4 | CSR-04 | ScholarRecord version 1 includes source courses with nullable IDs, names and credits. | Migrate legacy academic, activity, certificate, community and profile consumers. The compatibility record still contains rawProfile. Never serialize it for another actor. |
| 5 | ARCH-03 | The Scholar reviews, edits or dismisses a local proposal. Only confirmation requests a write. | Add the same separation to generated suggestions across engines. Dismissals are local. |
| 6 | ARCH-05 | The summary route and database command enforce owner, onboarding, revision and field constraints. Direct authenticated changes to summary are blocked. | Extend to other profile fields. Exercise concurrent updates and browser reload against a fully migrated local stack. |
| 7 | CSR-05 | A request key, actor, command source, consent timestamp and payload digest accompany a single transaction. Test covers replay after removal. | Extend to other write services and test simultaneous requests. |
| 8 | ARCH-09 | Private history distinguishes the actual actor from the reported verifier, preserves withdrawals and records times for new events. | Enforce authoritative issuers and invalidate downstream trust. Existing verification rows remain owner-writable and cannot prove independent verification. There is no historical backfill. |
| 9 | CSR-06 | A Scholar can correct, export or remove the saved summary and reach existing link controls. PostgreSQL test exercises owner revocation and subsequent anonymous resolution. | Complete full portability, retention decisions and deletion workflows. Removing a summary leaves achievements intact. |

## Checking badges from My Record

Select **View badges (opens in a new tab)** below the summary to check existing badges without leaving an unsaved draft. Opening the Badges page does not confirm a change or award a badge.

## Verification and release

Run `npm test -- record-summary` for the UI, projections, API and PostgreSQL fixtures.
The fixtures load selected migrations and supply missing infrastructure tables. Full database replay and a signed-in browser check remain separate release gates.

Apply the migration only in an isolated environment first. Verify an onboarded Scholar with one active record at `/record`. Review a draft, dismiss it, then confirm a second draft. Reload, inspect the JSON export, remove the summary and reload again. Verify the achievement form still creates an empty record for a first-time Scholar. Multiple active records are intentionally ambiguous and require reconciliation.

Review event retention before release. Receipts cascade with the record and claim history cascades with the achievement. UUIDs in history may outlive the reported verifier's profile. The observer adds writes to verification transactions. If rollback is needed, restore the prior app, remove the observer and guard triggers, revoke the new command grants, and preserve the private tables for authorized reconciliation. Saved corrections require a separate user-authorized correction.

## Profile deletion follow-up

Apply `20261214160000_record_claim_profile_retention.sql` immediately after the summary migration in the isolated stack. Event actor and reported verifier IDs now follow the lifetime of their respective profiles. The migration clears pre-existing orphan references. A deletion-triggered withdrawal cannot reintroduce a deleted identifier. Claim history still follows its achievement. This change concerns physical profile deletion. It does not define time-based expiry or grant trust to a reported verifier.

Run `npm test -- record-claim-retention record-summary` to check migration cleanup, withdrawal history, independent actor and verifier deletion, and final achievement deletion. The isolated profile recovery workflow now signs a disposable Scholar into the real app, checks anonymous and mismatched-owner denials, and compares the confirmed summary with the database and JSON export before removing it and reloading. The service client only prepares, observes and removes the fixture. Summary changes go through the browser and authenticated route.

The application can roll back independently. Preserve the foreign keys and insertion guard together on rollback. Never reconstruct cleared identifiers. If the command must be disabled, revoke execution on both signatures and roll back the app. Do not activate the original history observer without this follow-up.
