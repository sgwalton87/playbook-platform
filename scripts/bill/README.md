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

## Google Secret Manager option

15 December 2026 · Integration owner · [Release controls](../../docs/releases/workshop-finance.md) · [Google direct federation](https://cloud.google.com/iam/docs/workload-identity-federation) · [Vercel OIDC](https://vercel.com/docs/oidc)

This is an optional server credential source. It creates no cloud resources or permissions. Confirm provider and cloud usage costs before setup, including Google secret versions and access operations. Each connection performs one exchange and two secret reads. Never send values in chat, logs or screenshots.

1. Confirm the Google project number and global secret metadata independently in Secret Manager. Only the production OAuth pair named BILL_PRODUCTION_CLIENT_ID and BILL_PRODUCTION_CLIENT_SECRET is supported in this mode. Each needs its own enabled numeric version. Stop on missing or different names, regional secrets, a developer key, sandbox credentials, or uncertainty about scope. Do not relabel a credential.
2. A cloud administrator must independently review a dedicated workload identity pool and provider in that project. Restrict issuer, audience, subject and attribute conditions to the verified Vercel team, exact Playbook project and production environment. Verify a preview and another project are denied. Use direct federation. Grant the specific mapped production principal Secret Manager Secret Accessor on just these two secrets. Never grant it project-wide, use a broad pool principal, share the PBOS invoker, or create a service account key. Treat all code sharing this production identity as able to request both secrets. Require a separate isolated workload if that scope is unacceptable.
3. In the production server environment only, retain the organization, scope and cost checks above. Omit both direct credential variables from Vercel. Set the following metadata after approval. Do not use a public prefix.

| Variable | Required setting |
|---|---|
| BILL_PRODUCTION_CREDENTIAL_SOURCE | google-secret-manager |
| BILL_PRODUCTION_GOOGLE_PROJECT_NUMBER | Independently confirmed numeric Google project number |
| BILL_PRODUCTION_GOOGLE_PROVIDER | Full audience beginning //iam.googleapis.com/projects/ followed by that number and /locations/global/workloadIdentityPools/POOL/providers/PROVIDER with the approved pool and provider identifiers |
| BILL_PRODUCTION_CLIENT_ID_VERSION | Positive numeric client ID version |
| BILL_PRODUCTION_CLIENT_SECRET_VERSION | Positive numeric secret version |

4. Run `node scripts/bill/verify-connection.mjs --check-config` in the intended environment. It reports configuration flags and makes zero provider requests. The read and write flags indicate control settings only. They should both be false for the initial probe. A configured result cannot establish secret access, credential validity, organization identity or real receivables permissions.
5. Only after finance clearance, run the read-only check within the approved production identity. A local shell cannot substitute for Vercel runtime identity. For the Vercel app, verify the bank independently, set BILL_PRODUCTION_BANK_VERIFIED to the verified organization ID and temporarily set BILL_PRODUCTION_CONNECTION_CHECK=enabled. Keep both BILL_PRODUCTION_READBACK and BILL_PRODUCTION_CREATE_INVOICES off. In Workshop accounts, an authorized finance operator can then select **Check BILL connection** and confirm. This runs the same read check as the CLI. It returns only the environment, checks and UTC time after checking the operator again. It never returns or stores invoice contents. Turn off the check immediately after the attempt. Retain redacted results only. Verify an actual API read before enabling readback. Keep invoice issuance, mail and scheduled refresh disabled pending separate approvals.

Never mix direct and federated configuration. A missing binding, failed exchange or mismatched version stops the attempt. There is no fallback. For rotation, verify and pin the replacement versions together, rerun the authorized read check, then retire old access. For rollback disable all operations, revoke the two grants, remove the binding metadata together and restore the approved release. Keep previously linked invoice history intact.
