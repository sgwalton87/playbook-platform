# T29A/B institutional draft-only slice

An authorized operator must provision a separate private template register; no real legal text is in this repository. An immutable version and SHA-256 digest bind the draft to the authoritative template. Only reviewed template body content intended for internal display should be provisioned; do not include internal appendices or source notes. Dynamic placeholders must be complete, and signature, acceptance and release references cannot be prefilled. No private template has been provisioned by this change. Synthetic fixture content is not legal advice or a real agreement.

The server uses a separate capability digest + explicit operator allowlist +
current active founder/admin profile. No defaults or seed data exist.
Internal quote draft intake at /admin/institutional-contracts/quotes creates a
new immutable revision using the exact expected latest version. All intake
revisions are initially unapproved, non-current and hold unverified proposed
authority references. The contract command rejects these drafts. Manual
references, a workshop contact and BILL customer identity are never signer proof.

The private review screen /admin/institutional-contracts/quotes/review and
POST /api/institutional-contracts/quotes/review implement an author-attributed
review request, a separate authorized reviewer queue and an immutable, exact
first-approval receipt. The review command requires both server-only capabilities,
a current active founder/admin operator and (for review decisions) a separately
provisioned reviewer allowlist. A third, separately provisioned active authority
verifier must attest the exact draft digest, independently verify customer
signer, provider signer and distinct payer authority, supply private evidence
references and all missing template merge fields. Evidence expires and can be
revoked; no UI/API can provision grants, verifier evidence or legal approval.
No real grant or evidence is seeded. The author, reviewer and verifier must
be distinct; compare-and-set and immutable request/decision records preserve
the original unapproved snapshot and exact approved fingerprint. Missing,
expired, revoked or altered evidence, stale revisions, self-review and
unattributed historical approvals fail closed. Existing approved/current rows
and their history are preserved; there is no implicit amendment/supersession
or permission to prepare/export an unattributed legacy quote. Such a row
requires a governed proof/migration path or a new independently reviewed quote.

The internal decision is approved-for-counsel-draft only, not an executable
quote or clean partner contract. The private template remains attorney_review.
No activation, send, signature, invoice or payment allowed by this route. 
The draft command locks the exact current quote while creating a
single immutable draft with digest; repeat requests return the same draft,
changed/superseded quote or altered terms fail closed. No external scheduling,
tokens, email, signatures, invoice or payment actions exist.

Feature flags INSTITUTIONAL_CONTRACT_DRAFTS and INSTITUTIONAL_QUOTE_REVIEW,
with distinct server-only keys INSTITUTIONAL_CONTRACT_DRAFTS_KEY and
INSTITUTIONAL_QUOTE_REVIEW_KEY, stay off/unset; never configure on production
without explicit independent review. The route is /admin/institutional-contracts
and its server command is /api/institutional-contracts. No link is shown in the
general admin UI pending role/authority review. The operator review screen has a draft-only PDF download from the exact persisted quote/revision/draft ID/document digest. It also rechecks the live exact independently approved receipt, verifier/reviewer eligibility,
current evidence, template digest and current revision after rendering before returning bytes. It uses the existing server-side React PDF renderer with built-in Helvetica; unsupported glyphs or oversized uninterrupted tokens fail closed instead of risking silent corruption. The PDF has a fixed draft/not-executed watermark on every page, private no-store response and generic attachment filename. Synthetic multipage PDF bytes were text-extracted locally. Browser, visual layout, accessibility/tagged PDF, deployment and real template export have not been verified. A future clean partner copy requires counsel approval and separate
versioning; draft never becomes executable.

Standalone synthetic integration: node --test scripts/qa/launch/isolated/institutional-contract-draft.mjs scripts/qa/launch/isolated/institutional-quote-intake.mjs scripts/qa/launch/isolated/institutional-contract-pdf.mjs scripts/qa/launch/isolated/institutional-quote-review.mjs
(PGlite disposable DB, real SQL function and HTTP Request handler, simulated
authenticated identity, no provider or network). Full application build,
browser usability, production-schema compatibility, hosted signatory proof and
independent review not run. The three historical suites were rerun on their pinned
pre-review migration scopes; the new quote review suite applies all four
migrations and exercises the new end-to-end synthetic draft-to-PDF path and
negative authority, revision, and legacy gates. No T29 or G09 acceptance.

## T29 intake dollar-entry and privacy regression
The operator enters USD dollar strings, not raw cents. Exact decimal parsing
requires all five explicit nonnegative values, rejects more than two decimals,
exponents, currency symbols, separators and over-limit values rather than
rounding or implicitly treating a blank as zero. The live line/subtotal,
discount, tax and total preview precedes the save. The existing API, private SQL
and approval snapshot still use integer cents; no authority, sign, send,
invoice or payment gates changed. Reload converts persisted cents back to
display dollars. Visibility changes clear draft state without browser storage;
the user is told to reload the last saved revision and confirm any in-flight
save. The author and separate reviewer still need to compare against a trusted
source; the amount preview is not authoritative ingestion.

Regression fixture: 50,000.00 + 7,500.25 + 0.00 - 5,000.10 + 125.05 =
52,625.20 USD (5,262,520 cents). The exact intake and review components
were bundled in a minimal local shell and exercised in mobile Chromium against
the existing real HTTP handler and four SQL migrations in disposable PGlite
with synthetic identities. An emulated visibility event cleared the screen;
reload restored only the saved revision. This is not live iPhone Safari,
integrated site styling, managed Auth, hosted certification or legal approval.
No paid activity or new dependency was provisioned.

Run the pure test with `node --test scripts/qa/launch/isolated/institutional-quote-amounts.mjs`.
Run the optional local browser fixture with the existing React, React DOM,
PGlite and Playwright dependencies plus an isolated esbuild install and local
Chromium. Set T29_ESBUILD_MODULE, T29_PLAYWRIGHT_MODULE, T29_REACT_MODULES or
T29_CHROMIUM to the installed module/executable paths if not resolved by default;
then `node --test scripts/qa/launch/isolated/institutional-quote-amounts-browser.mjs`.
Do not use a production database, browser session, account, private template,
or payment provider for the fixture.

### Interrupted independent quote decision: exact historical receipt (isolated candidate)
- The review screen still clears every quote identifier, form, authority record and receipt on visibility change; a delayed response cannot repopulate it. It retains only a non-identifying in-flight uncertainty flag. Missing from the pending queue does not establish a decision.
- The original, currently authorized reviewer alone can look up their historical decision by exact quote ID and revision. The read-only receipt RPC checks both private capability hashes, current active operator and reviewer designation, and the immutable request and decision owner; it returns only the exact revision, request ID, draft fingerprint, recorded UTC time, decision, and false external-action flags. Missing, pending, and someone else's receipt have the same unavailable result. Expired/revoked authority and subsequent revisions do not turn historical evidence into present authority; existing draft/PDF guards remain unchanged. There is no replay or mutation route in the receipt RPC.
- Synthetic browser tests intentionally hold the response after the actual database commits approval or return, or withhold the database mutation altogether. Resume, retrieve the correct historical decision or unavailable result, and verify no second mutation, no quote data in browser storage, no access by another reviewer or author. This is local Chromium iPhone emulation and real disposable PGlite SQL/HTTP handlers, not hosted Auth, iPhone Safari, legal approval, signing, invoicing, payment, activation, or release acceptance.
