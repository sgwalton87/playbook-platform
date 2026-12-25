# Database job evidence for T02 and T03

Playbook Release Engineering • December 22, 2026

Use this read-only supplement to check two existing Database Certification dispatches. The regular check_ci.py inspection and all independent release checks still apply. Do not dispatch jobs with this tool.

## Offline checks

From scripts/qa/launch, run `python3 -B -m unittest test_ci test_db_pair`. These tests use synthetic metadata and never contact GitHub.

## Collect evidence

Once an isolated candidate is eligible, use an authorized GitHub CLI session with read access. Supply the full candidate SHA, branch name and two previously recorded workflow run IDs in order.

    python3 -B check_db_pair.py "$HEAD_SHA" "$BRANCH" "$FRESH_RUN" "$LEGACY_RUN"

Both runs must be from workflow_dispatch. The fresh run has legacy_activities off. The upgrade run has it on. This tool infers the path from step outcomes in the pinned workflow. It checks the actual checkout and canary diagnostic in each job log without writing logs to disk. A changed workflow requires separate review of the full contract, including legacy conditions. Never update the digest just to make the check pass.

A zero exit means the receipts are complete for inspection. Every result remains HOLD. This does not demonstrate schema parity, provider behavior, restoration or independent acceptance. Record only redacted results with the run URLs in the existing tracker. If a run or attempt changed, reconcile the current evidence before proceeding. Do not rerun a failed assertion automatically.

Related files include check_ci.py and .github/workflows/database-certification.yml at local QA revision c74f26041ec9001570e89236180e95f90e0dee05. The [launch map](https://docs.google.com/document/d/1yGB1bxTvnubKoU2rSAzoMq15MgAlVHVQFWcJJyx7X2s/edit) governs the connected sequence.

## December 24, 2026 · isolated CI and database review

The [T02 verdict](https://github.com/sgwalton87/playbook-platform/pull/559#pullrequestreview-6498549139) covers isolated CI controls on `458ef1f357715bbda46d11549e49888b54ac6ce1`. It excludes activation, role certification, skipped work, T03 and release. The review binder retains the original hold and attempt, checks the prior T01 receipt and rejects changed review text, a different actor, incomplete jobs or a mismatched checkout. Use the frozen manifest for registry work. The later QA manifest adds evidence hooks to T04, T05 and T26. Never replace the frozen manifest to reconcile those entries.

The database workflow at this exact candidate matches 4916a4e8. The change from c74f2604 adds two ordered Record migrations to the six earlier migrations and runs the session access preflight. All 69 step names and all four legacy conditions match the earlier contract. The checker keeps the original digest for other revisions and requires the reviewed digest for this candidate. It reports the hash of the actual input and rejects reversed dispatch order.

- [Fresh database](https://github.com/sgwalton87/playbook-platform/actions/runs/51558297660/job/159346919375) · four legacy steps excluded.
- [Legacy upgrade](https://github.com/sgwalton87/playbook-platform/actions/runs/51624707680/job/159569007023) · 73 successful job steps including setup and cleanup.
- Both checkouts matched, with the expected failure diagnostic in each. Each was attempt 1. Redacted pair report SHA-256 `177cf9dea80ade14992683345101f88adeba7dd8c6ab8eb906b2d3d8ec1a37de`.
- Initial inspector regression raised on reversed runs. After preserving the structured blocker, 37/37 offline tests passed.
- T03 hold receipt `07f8f45331cddedc2802070db7cc4e924b48e892a2b534edc4bfa60c5f75cfe1`. Compare catalogs, grants and fixture checksums, restore into a separate disposable target and verify owner and cross-tenant reads before independent review. Neither job attests to these remaining checks. Do not redispatch the pair for this purpose.

## Activity schema comparison and restore, December 24, 2026

Database Engineering · QA only. From the repository root with a complete PostgreSQL 18
toolchain on PATH, run `python3 -B scripts/qa/launch/isolated/activity_restore.py`
as an unprivileged user. This creates a private temporary cluster with no TCP listener.
It accepts no database URL or external dump. The inputs are checksum pinned.
Compare the two [local results](activity-restore-evidence.json) before considering an
integrated candidate. These results were generated with PostgreSQL 18.7.

The original empty legacy fixture retained a direct auth-user delete cascade and
the four historical owner policies alongside a restrictive read policy. The QA-only
upgrade checks the expected policy names and key before changing the empty table
in one transaction. It retains the profile reference and only the learner-gated read
policy from the fresh path. Never use this script to migrate a populated installation.
An unexpected policy name, missing legacy key, disabled RLS or existing row stops
the rehearsal. On failure the transaction rolls back. Reconcile unexpected data
separately and review a forward migration before touching a real installation.

The comparison checks normalized column definitions, constraint definitions,
indexes, column grants, row security and policies, and three synthetic same-title
activity rows. It restores a custom-format dump into a different empty database
in the same disposable cluster and repeats the comparison and role reads. Auth
and learner helpers are stubs. This does not prove populated historical upgrades,
credentials, private relationships, full Supabase grants/functions, hosted recovery
or the frozen candidate. The fixture also appears in T19. Reconcile its fingerprint
before a successor run. Do not overwrite the existing T03 hold or reuse old CI credit.

## Same-title credential recovery · December 24, 2026

From the repository root run `node scripts/qa/launch/isolated/credential-restore.mjs`.
The [local result](credential-restore-evidence.json) compares loading three credentials
before and after the visibility and résumé migrations. Each has the same title.
Two owners share one course. Only one credential is withdrawn in the disposable
fixture. Its physical row stays intact while that credential, badge and résumé
proof disappear from owner reads. A new PGlite instance loads the backup and
rechecks identities, row digests and both owners' access without an owner filter.

Scope is limited to the learning schema through its badge policy, the visibility
migration and the résumé view. Auth, profiles, reward inputs and store dependencies
are stand-ins. This provides no hosted, full database or production certification.

## T03 source-connection parity diagnostic · December 24, 2026

The corrected hosted fresh [run 51702457639](https://github.com/sgwalton87/playbook-platform/actions/runs/51702457639/job/159826883728) passed the 14 previously failing permission checks but exited during an unlabelled restore guard. The observed provider tag is 17.12.0.012. Its [initialization defaults](https://github.com/supabase/postgres/blob/17.12.0.012/migrations/db/init-scripts/00000000000003-post-setup.sql) differ for postgres and supabase_admin. [SET ROLE](https://www.postgresql.org/docs/17/sql-set-role.html) retains the session login settings. Thus the same effective role can deparse an identical foreign-key constraint differently by schema visibility. This exact class of mismatch reproduced in both native paths using those role defaults, not the actual Docker image.

The snapshot now explicitly uses deterministic connection-local formatting; it retains the complete existing data, policy, column, grant, RLS and constraint projection. The administrative source-binding check and all restore isolation requirements are unchanged. A fixed named guard label identifies failure without printing a database URL or digest. Review the candidate before launching even one hosted fresh run; if any guard fails, stop rather than rerun or start legacy.

Reproduce offline with the PostgreSQL 17 toolchain and pg_cron extension:
```bash
bash scripts/qa/launch/isolated/t03-native-rehearsal.sh fresh
bash scripts/qa/launch/isolated/t03-native-rehearsal.sh legacy
bash scripts/qa/launch/isolated/t03-hosted-guard-negative.sh
node scripts/qa/launch/isolated/record-relationship-hosted-local-check.mjs
(cd scripts/qa/launch && python3 -B -m unittest test_ci test_db_pair test_record_restore_pair)
```
The guard test uses mocks only; the native rehearsal uses fictional provider schema and no externally supplied database. It proves the source-connection formatting correction and separate native recovery, not exact hosted runtime behavior, hosted acceptance, managed Auth, or launch. See [source-pinned local evidence](t03-source-connection-parity-evidence.json). Keep T03 HOLD pending fresh and legacy hosted receipts and independent verdict.
