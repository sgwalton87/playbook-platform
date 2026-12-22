# Portfolio media kit share creation

Owner — Playbook OS Engineering
Last updated — December 16, 2026

## Purpose

An onboarded learner can create a link for a selected media kit. The private
command runs with an empty search path. Calling the random byte generator
without its schema caused PostgreSQL error 42883 before the share was saved.

The [forward migration](../supabase/migrations/20261216180000_portfolio_share_creation.sql)
looks up the installed pgcrypto extension and verifies that it owns the exact
integer overload. It qualifies that call when replacing the existing command.
The 32 random bytes, packet allowlist, expiration checks, owner permissions
and public resolver stay unchanged. No existing link needs regeneration.

## Verification and recovery

Run the [database regression](../tests/unit/portfolio-sharing/portfolio-share-creation.test.ts)
with Vitest. It covers both public and extensions installations, restricted
creation, selected fields, expiry and owner revocation.

If the extension or command differs from the expected installation, stop and
inspect the schema and grants. Keep the search path empty. If rollback is needed,
restore the prior private function definition from the
[original migration](../supabase/migrations/202608160069_governed_portfolio_nil_media_kit.sql)
in a reviewed forward migration. That restores the creation failure and leaves
stored shares intact. See the [database handbook](DATABASE.md).
