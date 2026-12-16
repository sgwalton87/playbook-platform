# Reward store authorization and unit checks

15 December 2026 · Playbook Engineering · [Currency rules](../INTELLIGENCE/FINANCIAL_LITERACY.md) · [Release process](../RELEASE_PROCESS.md)

## Why the store needs this change

An eligible learner in a disposable PostgreSQL fixture reached the public redemption function and received SQLSTATE 42501. The public function runs with the caller's privileges. The original migration revoked the caller's permission to invoke the private implementation. The previous database check tested only the public signature and grant.

The [migration](../../supabase/migrations/20261215194500_store_redemption_invoker.sql) allows authenticated callers to execute one existing private function. The private schema must stay outside the exposed API schemas. Verify that the implementation still binds the actor to auth.uid(), checks current learner eligibility before replay and obtains price and inventory from the product. No table writes are granted. Anonymous execution stays disabled.

## How to verify

Run the [role and amount tests](../../tests/unit/economy/store-redemption-parity.test.ts) with the economy suite. The in-memory fixture uses selected migrations, a synthetic session and the rewards POST handler. It exercises the database independently before the route call. Eligible learners spend only coins. The existing transaction awards 25 XP once. Withdrawing onboarding denies replay. Restoring it returns the original receipt.

The [database check](../../supabase/tests/canonical_learning_economy_preflight.sql) runs inside a rolled-back transaction in the existing isolated certification job. Check that full migration replay, redemption, retry and revocation pass. Check the separate isolated returning-session results for records, campaigns and learning exports on the same revision. Synthetic sessions do not establish live release or mission acceptance.

Before release, independently verify the target schema, function grants and private schema isolation. On an approved disposable deployment, compare the accessible invoice and store balances before and after changing only XP, only coins and only cents. Verify an insufficient balance, exact-price redemption, one receipt on retry, the XP award and unchanged dollars. Retain the revision and results.

## Recovery

Withhold redemption if verification fails. Before any rollout, reverting the PR removes the proposed changes. After application, a separately reviewed reversal of the one private execute grant restores the prior denial. Preserve all ledger entries and receipts.
