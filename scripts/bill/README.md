# BILL invoice access check

This manual server check authenticates, checks the active organization and reads at most one invoice. It discards the result and reports only the environment and two success flags. It cannot send or create an invoice. The separate [workshop register](../../docs/releases/workshop-finance.md) has independently gated read and write operations. This check installs no schedule.

Finance must verify the actual app scope in BILL, organization ID and name, ownership of payment details, approved operator, permission to read receivables and zero added cost. The script trusts operator metadata and cannot determine actual scope from credentials. Keep Full access credentials disconnected. Use a dedicated Accounting data access app and a restricted runtime identity. Never relabel sandbox credentials.

After approval, use a short-lived isolated server job with BILL_ENVIRONMENT set to sandbox or production. Use BILL_SANDBOX_ or BILL_PRODUCTION_ respectively for all following suffixes.

- ORGANIZATION_ID holds the confirmed BILL ID for Playbook Series Inc.
- VERIFIED_ORG_AND_SCOPE repeats that ID only after independent verification.
- ACCESS must equal Accounting data access.
- NO_ADDED_COST_CONFIRMED must equal yes.
- CLIENT_ID and CLIENT_SECRET come from the corresponding secret manager bindings. Never use command arguments, public variables, logs or committed files.

Run node scripts/bill/verify-connection.mjs once. Stop on any failure, including unsupported organization lookup. Do not broaden permissions. Remove job secret bindings after use. An invoice read does not prove creation, sending or settlement. Review those separately against signed terms with duplicate prevention and reconciliation before enabling writes.

Run npm test -- tests/unit/bill/connection.test.mjs for offline checks.

[BILL OAuth](https://developer.bill.com/docs/oauth-client-credentials) · [Organization](https://developer.bill.com/reference/getorganization) · [Invoices](https://developer.bill.com/reference/listinvoices)
