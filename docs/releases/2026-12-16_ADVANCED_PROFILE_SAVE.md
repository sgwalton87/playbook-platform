# Advanced profile saves

Playbook Platform Engineering · December 16, 2026

The [advanced editor](../../app/profile/advanced/page.tsx) can report a failed save for a signed-in Scholar even when the owner and revision match. PostgreSQL interprets `current_role` in the permission check as the current database role, usually `authenticated`.

The [follow-up migration](../../supabase/migrations/20261216001100_advanced_profile_role_resolution.sql) names the local value `profile_role_for_edit` so the check uses the stored profile mode and its existing role fallback. It preserves the role list, invoker privileges, owner check and receipt format. It requires the [original command](../../supabase/migrations/20261214230000_confirm_profile_changes.sql) and its restricted execute grants.

## Verification

Run the [advanced save regression](../../tests/unit/onboarding/advanced-profile-role-resolution.test.ts) with the onboarding tests. On an isolated migrated build, save from two Scholar sessions. Confirm one revision wins, stale changes are rejected and an identical retry adds no receipt. After switching to a non-learner profile mode, verify that both a fresh advanced save and a replay are denied.

## Rollback

If a rollback is required, restore the prior function body with a reviewed replacement migration. Keep the existing grants, revisions and receipts. The earlier body can reject valid advanced saves again.
