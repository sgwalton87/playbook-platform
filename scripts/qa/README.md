# Trusted local Scholar QA

Playbook Platform Engineering maintains this exact-commit acceptance check. Updated November 20, 2026.

Dispatch **Platform QA** on the candidate branch and explicitly enable **Approve synthetic Scholar writes to the disposable localhost stack**. Public QA is independent. The trusted job requires a GitHub-hosted runner. It checks out the dispatch SHA, builds against a disposable Supabase database, checks the SHA reported by the running app, and runs the Scholar browser journey against loopback. It stages migrations in a new directory and stops the stack without a backup even after a failed browser assertion.

Supabase sends confirmation messages to the local Mailpit inbox. The job blocks external SMTP and uses only credentials returned by the local stack. The browser allows Playbook, Supabase, and the public CAPTCHA test widget. The job uploads a step ledger and, if the Scholar screen renders, a synthetic dashboard screenshot. Raw browser traces, mail contents, process logs, and credentials are excluded. The ledger links the relevant entries in the 107-capability inventory from the same workflow run.

The disposable job pins Supabase CLI 3.2.0, the version observed in successful isolated Profile Recovery QA. The 2.109.1 image set failed on the feed image storage-policy migration with SQLSTATE 42501. Replay uses the tracked SQL and the existing local migration normalizer.

The local profile can complete onboarding without PBOS connector authority. The ledger reports activation separately and keeps the role uncertified. A complete journey with activation requires a distinct approved isolated PBOS runtime.

Related references are [Platform QA](../../.github/workflows/platform-qa.yml), the [Scholar acceptance spec](../../tests/acceptance/trusted-local-scholar.spec.ts), and the [inventory exporter](../pbos/export-capability-certification.ts).

### Scholar activation evidence · December 12, 2026

The current isolated workflow still expects HTTP 202 and pending activation. It supplies no PBOS connector or approval identifiers. Its success cannot certify activation.

The [browser spec](../../tests/acceptance/trusted-local-scholar.spec.ts) also supports an assertion for a separately authorized disposable integration. Only that future harness should pass `PBOS_QA_EXPECT_SCHOLAR_ACTIVATION=activated` and the two expected Scholar approval IDs to the test. This changes the assertion only. It grants no authority and does not provision or configure a connector. Keep signing material out of the browser runner.

The positive assertion requires HTTP 200 and checks the returned dashboard against the durable owner, role, goal, sections, approval references and provenance immediately and after return login. Independent provider receipts are still required. See [the fixture tests](../../tests/unit/platform/scholar-activation-evidence.test.ts).

The isolated profile recovery workflow chooses seven available ports outside the Linux runner's ephemeral range before Supabase starts. It exports the selected Mailpit URL to later steps. This avoids depending on port 55424 remaining available during image pulls. The separate trusted Scholar workflow retains its fixed loopback targets.
