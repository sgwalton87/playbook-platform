# Durable first-content and baseline coordination

- **Owner:** Playbook OS Engineering
- **Last updated:** December 18, 2026
- **Purpose:** Serialize first lesson delivery intent and baseline persistence for one verified course enrollment and published revision.

The private SQL port uses the same existing before-survey HMAC slot for both operations. Binding adds an immutable enrollment HMAC; it never stores a raw learner or enrollment ID. Only the service database role can claim a boundary or append a first-content intent. Its narrow grants cannot update or delete either table. The two inserts share one PostgreSQL transaction advisory lock, including the receipt table trigger that guards older trusted writers. A new baseline requires a valid boundary and no committed content intent. An accepted baseline is still recognized by its exact authenticated receipt after content delivery. After-survey persistence and progress/award paths do not depend on this boundary.

`unmarked` means only that this private ledger has no marker. It is not evidence the learner has never had access to content. A real, approved authorized provider must first verify enrollment, immutable manifest revision and coverage of all content-entry paths, and execute scope claim, offer/write or lesson-delivery ordering on the same connection and within the appropriate transaction. Serve the staged lesson only after the intent commits. Do not repurpose legacy progress, timestamps, completion, or URL parameters to derive authoritative revision/first-content eligibility. A changed enrollment cannot reset exposure for the same learner/course/revision.

Nothing connects to the live course path. Existing learning remains available without surveys; if a future provider outage or bypass allows untracked exposure, exclude that scope from baseline measurement, not from learning. Before activation, verify immutable manifest publication, role grants in the full staging migration chain, retention/erasure of all three linked receipts/answers/markers, and signed-in browser behavior. Completion provenance for the exact revision is separate.
