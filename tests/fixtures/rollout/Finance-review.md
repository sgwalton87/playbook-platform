# Nonprofit receivables rehearsal

Finance owns business verification. Engineering owns this offline fixture. Updated 15 December 2026.

Run [checks.mjs](checks.mjs) with Node 22 and --experimental-strip-types. Run [run.mjs](run.mjs) with an output directory for the browser checks. In Finance select Test a mismatched account. The rejection should leave the ledger unchanged. The example organization keys in [finance.mjs](finance.mjs) are synthetic. Neither email nor card approval establishes authorization to invoice.

Before any separate sandbox integration verify the nonprofit organization, receivables entitlement, API access, plan cost, currency, settlement account owner and Finance approval. Keep the nonprofit ledger isolated. A production service would need server-side identities, durable transactional uniqueness, authenticated provider readback and independent authorization. This simulation supplies none of those live services.
