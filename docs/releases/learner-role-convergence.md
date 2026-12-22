# Align stored learner roles across upgrades

15 December 2026 · Playbook Access Control · [Record checks](record-permission-parity.md) · [Store checks](store-redemption-parity.md)

## Purpose and scope

A fresh database already matches the [application check](../../lib/auth/learner-authority.ts). An earlier installation may still normalize signup aliases when authorizing a stored profile. The [migration](../../supabase/migrations/20261215202000_learner_role_convergence.sql) restores the existing strict predicate in place. Only a null active mode falls back to the stored role. A requested role never grants access. Signup input handling stays unchanged. No profiles are rewritten.

## Release review

Inspect the existing helper, its owner and grants before application. Stop on an unexpected definition. Confirm that the private schema stays unexposed. Assess the impact of legacy values with authorized aggregate counts before rollout. An affected account can lose access. Handle corrections through the authorized profile process and never infer a role from an alias.

Review the [synthetic upgrade test](../../tests/unit/permissions/learner-role-convergence.test.ts), the full isolated migration replay and signed-in role checks. Verify summary, learning export and reward decisions on the same release revision, including loss and restoration of access. On an upgrade, verify the strict predicate before enabling redemption. A successful clean replay alone cannot establish hosted parity.

## Recovery

Retain a reviewed schema snapshot. Withhold affected features on unexpected denials. Restore a verified strict definition through a reviewed migration. Do not restore alias-based authority or rewrite user profiles to work around denial.
