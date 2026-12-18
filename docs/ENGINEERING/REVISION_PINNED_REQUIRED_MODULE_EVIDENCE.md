# Revision-pinned module events for survey eligibility

- **Owner:** Playbook OS Engineering
- **Last updated:** December 18, 2026
- **Purpose:** Feed current, immutable-revision module evidence to #506 without reading legacy progress or touching awards.

The private ledger accepts only a trusted backend source's verified completion/revocation event. Each event is scoped to an authorized active enrollment and the current immutable published revision (#507), with an opaque enrollment slot and scoped HMAC source-event token. Required-module stream positions are contiguous and append-only; exact authorized retries are acknowledged without writing again, conflicting receipts and gaps fail closed, and only valid completion→revocation→recompletion transitions advance. Publication is locked before enrollment, and a SQL trigger protects order and required membership even when a trusted role attempts a direct insert. Raw event IDs, learner IDs, survey answers and lesson bodies are not stored.

The separate private reader has no mutation path. It loads the current required-set manifest and at most the latest verified or revoked event per required module. Missing events are not inferred, optional entries cannot substitute, and a revoked latest event invalidates positive #506 projection even if the old proof remains immutable. A new verified event after a previously revoked proof does not silently replace that old exact receipt; #506's correction policy still applies. Read the snapshot and record/project exact proof with the same trusted transaction executor to retain both locks.

Neither port is bound to a runtime provider or route. A follow-up must connect an approved current publication/enrollment provider and a revision-pinned authoritative course event source; the existing completion RPC writes unversioned progress and does not provide such events. Do not backfill from old credentials, percentages, timestamps, lesson opens, or caller-supplied state. No awards or learning state are written here. This is survey eligibility only, not a grant metric or claim of signed-in product readiness.
