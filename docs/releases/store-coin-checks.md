# Store example coin checks

15 December 2026 · Learning team · Mission 14

The [example store](../../components/store-v2/StoreV2.tsx) compares whole coin balances against whole coin prices and requires at least one item in stock. Zero-price examples are allowed. Negative, fractional, nonfinite and unsafe counts fail the check. The example redemption builder rejects an invalid price before producing a pending record.

[Unit checks](../../tests/unit/store-v2/store-v2.test.tsx) vary XP while holding coin balances fixed. This example does not authorize fulfillment, move funds or demonstrate hosted redemption accessibility.
