# Nonprofit receivables rehearsal

Finance owns business verification. Engineering owns this offline fixture. Updated 15 December 2026.

Run [checks.mjs](checks.mjs) with Node 22 and --experimental-strip-types. Run [run.mjs](run.mjs) with an output directory for the browser checks. In Finance select Test a mismatched account. The rejection should leave the ledger unchanged. The example organization keys in [finance.mjs](finance.mjs) are synthetic. Neither email nor card approval establishes authorization to invoice.

Before any separate sandbox integration verify the nonprofit organization, receivables entitlement, API access, plan cost, currency, settlement account owner and Finance approval. Keep the nonprofit ledger isolated. A production service would need server-side identities, durable transactional uniqueness, authenticated provider readback and independent authorization. This simulation supplies none of those live services.

## BILL-only walkthrough

Open Overview and follow the prompts from campus reply to reversal. The agreement, PO and Finance pages share the same fictional case. Withdrawing the PO before issue holds the draft. District outreach and outcome reports remain independent. The role labels model handoffs, with no identity checks. The review trail is in memory and clears on reload. No provider activity is possible from this page.

Run node bill-sandbox-check.mjs for an isolated [BILL OAuth](https://developer.bill.com/docs/oauth-client-credentials) contract test. Responses and authorization metadata are synthetic. There is no live transport or secret reader configured. Keep the real pair in a private password manager until Finance confirms the environment, organization, Accounting data access and no additional fees. A trial banner cannot prove sandbox status. Do not enter secrets in the HTML, source control, tickets or chat. A future approved sandbox test needs a server-only secret store scoped to that sandbox. No secret goes in NEXT_PUBLIC variables. If an actual key was disclosed, revoke or rotate it through the provider.

## Evidence and corrections • 15 December 2026

Engineering owns the local rehearsal. Finance verifies credit eligibility and the signed source. In Finance, the unsent draft takes gross, credit, terms and payer from the executed example. A mismatch blocks draft creation. Quote amounts and receipt examples in partnerships.mjs and cases.mjs are fictional test inputs, never defaults for a real campus.

Reporting owns the outcome rules. The synthetic roster in delivery.mjs drives enrollment, starts, completion and saved next steps independently of financial records. A missing observation pauses reporting. Removing evidence or changing one result invalidates the prior review. Restoring the original outcome also requires a new simulated review. Staff help gets the current permitted count only. Static exports represent the initial reviewed snapshot. Rebuild them for any new approved snapshot. Revocation cannot recall downloaded copies.

Full access was reported for the developer application. The mock adapter blocks that scope before requesting credentials. It cannot inspect Google Cloud settings or invoke BILL on its own. The next provider decision belongs to Finance. Confirm a dedicated sandbox app with Accounting data access, verify its allowed endpoints, and check ownership, access boundaries and costs before a separately approved test.
