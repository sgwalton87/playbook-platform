# Compass guidance and current evidence

**Owner:** Playbook Engineering · **Updated:** December 18, 2026

Compass explains each actionable recommendation in “Why this recommendation?”. The explanation shows the rule version, when the current snapshot was generated, input completeness, and which inputs are missing. “Limited” is a statement about input coverage, not a model-calibrated probability or a measure of the student. An actual trust score of zero remains a measured input; an unavailable score stays missing.

The link opens the Record evidence section without transferring evidence. Each evidence check calls the existing owner-bound endpoint and revalidates authorization against the current database decision. The response is private and uncached; a subsequent check replaces earlier results, including after issuer withdrawal. No new endpoint, migration, data store, or external send is introduced.

Run the isolated browser rehearsal from the repository root with Chromium available: `M19_BROWSER_PROOF=1 npm test -- tests/unit/compass/evidence-integrated.test.ts`. A custom offline Chromium installation can be selected with `M19_CHROMIUM_PATH`. The test uses the actual Compass page and handlers, a synthetic session and source coursework, and a disposable PostgreSQL-compatible fixture. It applies the repository's evidence authority migrations and makes a real issuer-withdrawal decision in that database. It does not prove a hosted auth or production rollout.

Related: [database handbook](../DATABASE.md), [Playbook architecture](../ARCHITECTURE.md).
