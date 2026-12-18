# Campaign access after approval withdrawal

15 December 2026 · Owner — Playbook Access Control

Protect an approved partner's unpublished campaign drafts when their authorization changes while the list is being fetched. The [campaign route](../../app/api/brand-partners/campaigns/route.ts) rechecks profile, onboarding, role, approval, both scopes and the verification ID after reading drafts. It performs the existing organization upsert once, returns a generic 403 on failed revalidation and marks GET responses private and non-cacheable. Creation still follows the existing POST path.

## Local proof and remaining work

Run `npm test -- tests/unit/brand/campaign-read-parity.test.ts tests/unit/brand/brand-campaign-authority.test.ts`. The [test fixture](../../tests/unit/brand/campaign-read-parity.test.ts) compares the handlers using a Supabase double with authenticated SQL against selected migrations in PGlite. It uses two fictional owners. SQL insert checks run in transactions that roll back. The original GET returned 200 after an in-flight withdrawal. The corrected response is 403 without campaign or organization fields. A separate case withdraws onboarding while the read is running.

This extends [PR 417](https://github.com/sgwalton87/playbook-platform/pull/417). Independent review and a complete-schema role and resource comparison are still open. Verify restored access, direct writes, cross-owner denial and mid-request withdrawal on a disposable environment at one commit. The final read reduces the exposure window but does not make separate network calls atomic.

## Rollback

Revert this change as a unit. No schema or credential changes are required. Reverting restores the exposure window. Restrict campaign reads until a verified replacement is in place.
