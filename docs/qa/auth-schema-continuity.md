# Auth compatibility rehearsal

Playbook OS Engineering · December 20, 2026

This disposable check extends [the isolated password policy test](https://github.com/sgwalton87/playbook-platform/actions/runs/50659543790) to the upgraded Playbook database. Run [Database Certification](../../.github/workflows/database-certification.yml) on qa/office-rollback-dec20 with legacy_activities enabled. Only the ephemeral runner has access to the test stack. No hosted credentials or mail are required.

[The probe](../../scripts/qa/auth-schema-continuity.mjs) creates local accounts and a private Feed post. Two instances of the same Auth image share one disposable database and signing configuration. The second enables leaked password protection. The probe verifies the original account, rejects compromised passwords, exercises single-use recovery, checks old and new session visibility through PostgREST, and checks report permissions before and after operator deactivation. It then signs in through the original instance again. Both instances are discarded with the runner.

Returning to the original instance is a compatibility check only. It cannot certify an actual provider migration, production recovery delivery, hosted timeouts, or continued leak protection on a provider without that feature. Never route hosted traffic to this workflow.

The local database models the observed `on_auth_user_created` trigger binding and pins the qualified initializer from [PR 532](https://github.com/sgwalton87/playbook-platform/pull/532). Verify confirmation twice and require rejection of an incompatible role before starting recovery.
