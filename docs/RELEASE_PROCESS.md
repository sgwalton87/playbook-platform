# Playbook OS Release Process

## Purpose
This document defines the release lifecycle for Playbook OS from development through deployment and rollback.

## Ownership
Owned by Playbook OS Engineering. Product owns launch scope and release notes; Engineering owns technical readiness, deployment, and rollback execution.

## Last Updated
December 21, 2026

## Related Documents
- Constitution: [../CODEX.md](../CODEX.md)
- Agent rules: [../AGENTS.md](../AGENTS.md)
- Master checklist: [MASTER_CHECKLIST.md](./MASTER_CHECKLIST.md)
- Roadmap: [ROADMAP.md](./ROADMAP.md)
- Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md)
- Database: [DATABASE.md](./DATABASE.md)
- Decisions: [DECISIONS.md](./DECISIONS.md)
- Release history: [releases/RELEASE_LOG.md](./releases/RELEASE_LOG.md)
- Auto sprint system: [auto_sprint.md](./auto_sprint.md)

## Development
- Start from an intentional branch and verify `git status --short`.
- Read scoped instructions and relevant handbook documents.
- Keep changes focused on the approved sprint or issue.
- Update documentation with behavior, architecture, database, UI, or process changes.
- Do not commit secrets or local-only configuration.

## Testing
Use the smallest reliable test set for the change plus release gates for production-impacting work.

| Change type | Expected checks |
| --- | --- |
| Documentation | Markdown link verification and repository diff review |
| UI | Lint, build, responsive review, accessibility review, screenshot when visible behavior changes |
| Domain logic | Lint, build, targeted unit tests, representative workflow tests |
| API | Lint, build, request validation checks, permission checks, error checks |
| Database | Migration review, RLS review, affected route/API checks |

### Back Office export checklist

Follow the [operator guide](BACK_OFFICE_EXPORTS.md) on the exact protected candidate. Preview shares production data. Use the participating support operator and record only sanitized evidence.

- [ ] On an iPhone, check the in-app browser and Safari. Cancel sharing first, then use **Share or save to Files** where offered. Reopen each saved file in Files and compare its contents. Record the browser, device, commit, time and result for each format.
- [ ] Compare CSV totals and role rows with the displayed page. Check the copy fallback, quoting and exclusion of names, contact details and private references.
- [ ] Check that **Prepare summary PDF** exports the current queue summary. Open the PDF in the iPhone share preview and check for a visible gap between the title and timestamp. Check **Print full page** separately. Expired or missing snapshots must offer no summary download.
- [ ] In an isolated fixture, revoke operator access during a report refresh. Verify that rows, CSV text and share controls disappear, the old file URL is revoked and a late response cannot restore it. Background and resume the page. A denied read must keep exports hidden. Recheck the Morning Review route under denied access.
- [ ] Record hosted revocation separately with authorized participants. Do not change a live administrator to simulate denial. Track untested cases as pending. If export scope or access fails, hold promotion and retain the prior compatible deployment.

## Build
Run `npm run build` before merging production-impacting changes. Build failures must be fixed before release unless caused by a documented environment limitation outside the repository.

## Lint
Run `npm run lint` for code changes and release branches. Treat lint failures as product-quality issues, not cosmetic issues. Historical backup snapshots, generated build output, and archived recovery files may be excluded from the active lint gate only when the exclusion is documented in `eslint.config.mjs` with a clear rationale; active application, library, route, migration, and test code must remain inside lint scope.

## CI
The desired CI release gate includes:

1. Install dependencies with the locked package manager workflow.
2. Verify formatting and markdown links.
3. Run lint.
4. Run tests.
5. Run production build.
6. Validate Supabase migrations and RLS policy expectations.
7. Archive build, test, and release artifacts.

## Pull Requests
Every pull request should include:

- Summary of changes.
- User, role, or system impact.
- Testing evidence with exact commands.
- Documentation impact.
- Security, privacy, database, and rollback notes when relevant.
- Links to checklist, roadmap, ADR, or release documentation when relevant.

## Versioning
Until public production launch, versioning follows roadmap milestones and beta release names. Production releases should move to semantic versioning:

- Major: incompatible product, API, database, or deployment changes.
- Minor: new compatible capabilities.
- Patch: fixes, documentation corrections, and low-risk improvements.

## Release Notes
Release notes should include:

- Release name and date.
- Product summary.
- Role impact.
- Technical changes.
- Database or migration notes.
- Known limitations.
- Verification commands.
- Rollback notes.

Historical release notes belong under `docs/releases/` and should be linked from release pull requests.

## Deployment
Production deployment requires:

1. Approved pull request.
2. Passing build, lint, and required tests.
3. Reviewed migrations.
4. Verified environment variables.
5. Confirmed monitoring and alert ownership.
6. Release notes prepared.
7. Rollback path documented.

## Rollback
Rollback planning must account for application code and database state.

- Application rollback: redeploy the prior known-good build.
- Database rollback: use forward fixes when destructive rollback is unsafe; prepare reversible migrations for high-risk changes.
- Feature rollback: disable or hide the workflow when a safe feature control exists.
- Communication rollback: update release notes and affected stakeholders with impact and resolution steps.

## Release Closure
After deployment, record release evidence, update [MASTER_CHECKLIST.md](./MASTER_CHECKLIST.md), add or update release notes under `docs/releases/`, and convert any material architectural lessons into [DECISIONS.md](./DECISIONS.md).

## Next lint dependency remediation — October 21, 2026

Purpose: remove the vulnerable braces dependency chain while retaining Next lint enforcement. Owner: Playbook OS Engineering. Related: `scripts/pbos/patch-next-eslint-glob.mjs`, `tests/unit/next-eslint-glob.test.ts`, `package.json` and lockfile.

The pinned Next 16.4.2 lint plugin uses fast-glob only in its get-root-dirs helper, through globSync(pattern, {onlyDirectories:true}). The dependency override replaces that operation's package with pinned tinyglobby 0.2.17, removing fast-glob/micromatch/braces from the installed graph. This is a library replacement, not an audit exception. Tinyglobby expands literal directory arguments by default; a narrowly scoped postinstall compatibility patch sets expandDirectories:false to preserve the existing root-discovery contract. No lint rule or severity changes.

The native Node patch verifies the exact plugin version, original helper SHA-256 and replacement package identity/version. It is idempotent and fails installation if an upgrade changes those assumptions. Review and retire this override/patch together when upstream ships a suitable dependency change; do not bypass a failed patch. Only the named plugin dependency is overridden, not unrelated glob users.

Verification: clean npm ci succeeded; npm ls reported the expected npm:tinyglobby alias without invalid dependencies; npm audit --audit-level=moderate reported zero known vulnerabilities. Behavioral tests cover default, literal, wildcard, brace, array and missing roots, including exclusion of nested directories for literal roots. Real ESLint execution still reports both internal-link and image violations. Full suite passed 828 tests across 227 suites; lint and production build passed. Remote exact-revision security validation is a separate release gate.

Sources: https://github.com/advisories/GHSA-vfj7-8cjw-p6xm (no patched braces release recorded when checked); https://superchupu.dev/tinyglobby/documentation (globSync, onlyDirectories and expandDirectories behavior). Source inspection of the installed pinned Next plugin established the limited call surface.

Coordinated release control: automatic Git deployment is disabled for main as well as the review branch in vercel.json. The owner authorized releases, but the Marketplace caller and hosted schema must move together. Merge only after checks pass, stage the intended production build, reconcile and verify required schema effects, and explicitly release the accepted revision. The previous deployment identity is retained in the evidence ledger for recovery. This setting does not waive any release gate.

## Database assertion exit integrity — October 21, 2026

Purpose: prevent a green workflow from hiding a failed database assertion. Owner: Playbook OS Engineering. Related: `scripts/pbos/check-database-preflight-exits.mjs`, `supabase/tests/certification_failure_canary.sql` and Database Certification workflow.

The supported psql client ignores numeric arguments to its quit meta-command. Nine historical failing preflights therefore returned success. The candidate replaces every such exit with a raised SQL exception under ON_ERROR_STOP. A source guard rejects quit commands in preflight scripts, and an isolated live PostgreSQL canary must return the documented SQL-error exit code 3 with its exact diagnostic marker. All real certification steps remain failing gates, without continue-on-error; explicit conditions allow later gates to run after an earlier assertion fails so diagnostics are complete. No hosted database is used by this workflow.

Legacy policy/index checks are evaluated against the current authoritative contract, not revived by reintroducing retired write policies. Anonymous private execution remains limited to the three public identity projections plus the governed portfolio-share resolver; membership is checked explicitly, not by increasing an unrestricted count. Direct Mentor writes, Event mutations and reward-duplicate inserts are separately denied. Historical database job success must not be claimed full certification until the corrected pipeline passes every assertion.
