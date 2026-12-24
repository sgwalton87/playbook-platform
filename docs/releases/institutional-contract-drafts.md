# T29A/B institutional draft-only slice

An authorized operator must provision a separate private template register; no real legal text is in this repository. An immutable version and SHA-256 digest bind the draft to the authoritative template. Only reviewed template body content intended for internal display should be provisioned; do not include internal appendices or source notes. Dynamic placeholders must be complete, and signature, acceptance and release references cannot be prefilled. No private template has been provisioned by this change. Synthetic fixture content is not legal advice or a real agreement.

The server uses a separate capability digest + explicit operator allowlist +
current active founder/admin profile. No defaults or seed data exist.
Only an independently authorized database operator may provision an approved
quote snapshot with verified institution signer and separate payer. Do not use
the workshop contact or BILL customer as signer authority. No web route can
approve, create, revise, execute or send an actual quote or agreement.
The quote snapshot schema and immutable template are exercised with synthetic fixture content only; authoritative private template provisioning, operator provisioning and approved quote ingestion UI remain to be built and reviewed. The draft command locks the exact current quote while creating a
single immutable draft with digest; repeat requests return the same draft,
changed/superseded quote or altered terms fail closed. No external scheduling,
tokens, email, signatures, invoice or payment actions exist.

Feature flag INSTITUTIONAL_CONTRACT_DRAFTS and separate server-only
INSTITUTIONAL_CONTRACT_DRAFTS_KEY stay off/unset; never configure on production
without explicit independent review. The route is /admin/institutional-contracts
and its server command is /api/institutional-contracts. No link is shown in the
general admin UI pending role/authority review. No durable PDF or browser proof
is claimed. A future clean partner copy requires counsel approval and separate
versioning; draft never becomes executable.

Standalone synthetic integration: node --test scripts/qa/launch/isolated/institutional-contract-draft.mjs
(PGlite disposable DB, real SQL function and HTTP Request handler, simulated
authenticated identity, no provider or network). Full application build,
browser usability, production-schema compatibility, hosted signatory proof and
independent review not run. No T29 or G09 acceptance.
