# Proposed · Compass pilot and evidence boundaries
PILOT-00 · Platform maintainer · 2026-12-15 · Local decision record for the December handoff

No funded cohort launches without an approved reporting plan, authorized data sources and a passed reporting rehearsal. No report leaves Playbook until its evidence reconciles, independent review is complete and an authorized signer releases that exact revision. Unknown is never zero.

## G0 scout
sgwalton87/playbook-platform at e2afd6bd1496bbaa761ff925d38b3c902c230196 (#399), initial branch fix/course-lesson-order. Local review branch pilot/compass-ca-contact uses that same base. Generated next-env.d.ts already dirty. Lesson locks remain pending separately. Mission 5 refresh confirmed 1/1/1. Reviewed 38 registered trees and 24 open PRs including #285 plan, #286 owner projection, #287 recommendations, #173 consent and #276 shell. Leave those changes intact. PBOS-CORE remains a governance reference. No #323 activation.

## Authority and first change
- Learner dashboard already links to app/compass/page.tsx. CompassCoreCard reads the signed-in learner's ag_progress through that page. Keep buildCompassReport and canonical learning (app/api/learning/courses, migrations 0033–0035) intact. First change after this record is tests/compass-pilot/route.ts, a disposable fixture adapter. Compose the help panel with that page only in the local test app.
- Reuse requireLearnerAuthority, requireOwner and privateResponse. ApplicationSupportRequestService requires a workspace and active support_tasks relationship. Never invent either. Keep app/api/support-context and revocation intact. No verified unassigned queue or reviewed local cohort registry found. Use only a disposable simulation. Require Program review of the school, cohort, rule, official source, alternate contact and staffed rota before real use.
- Only a fictional learner's own school, cohort and step may select the reviewed test card. A fixed student-facing excerpt alone may be displayed. Route just a synthetic return ID and topic after confirmation. Owner and backup see only their test queue. Escalate after one simulated school day to backup. Delete all state at shutdown. No model, transcripts, staff retrieval, provider or new table.
- Scholar Record #358 export is owner-only. Trust reports concern safety. Neither authorizes funder reporting. No approved snapshot engine identified. Proposed authority is versioned reporting rules over authorized learning events. Partner verification lives in app/api/admin/verification/community-evidence and relationship decisions, separate from learner access. A verified partner gets no implicit access to a record.

## Separate proposed tickets
Each row names one accountable role. PlaybookNoReply is designated for independent review of the [local contact exercise](PATH-CA-01.md). Other named staffing and approvals remain open. Hold beyond synthetic tests until assigned and approved. No issue posted.

|Ticket|Accountable role|First file or review and gate|
|---|---|---|
|PILOT-01|Learning maintainer|Review app/api/learning/courses/[slug]/route.ts for private resume, facilitator cohort isolation and replay|
|PATH-CA-01|Program lead|Review tests/compass-pilot/route.ts source and school match with counselor before connecting any rule|
|COMPASS-HELP-01|Learner product lead|Run tests/compass-pilot/run.mjs with privacy and safeguarding review before G2|
|DATA-01|Platform data maintainer|Verify docs/INTELLIGENCE/PLAYBOOK_DATA_MAP.md permissions, isolation and restore|
|HELP-01|Staff operations lead|Separate tests/fixtures/staff-search proposal after DATA-01. Rehearse Drive original, Command Center safe fact and withheld database view with revocation|
|PILOT-02|Reporting maintainer|Separate tests/fixtures/report-snapshot proposal after PILOT-01. Reconcile 20/16/12/9 and deny revoked exports before grants review|
|PARTNER-01|Partnerships maintainer|Separate tests/fixtures/district-queue proposal. Verify dedupe and suppression using fictional rows before import|

PILOT-03 and INSIGHT-01 wait for reviewed reporting. PARTNER-02 → SIGN-01 → BILL-01 → PARTNER-03 stays separate. No pricing, signing or policy adoption here. Rollback by stopping the test app and removing this isolated change. Independent signoff, scoped data approval and production authorization remain separate.

[Data map](../INTELLIGENCE/PLAYBOOK_DATA_MAP.md) · [Permissions](../../lib/permissions/rolePermissions.ts) · [Traceability](../INTELLIGENCE/PLAYBOOK_TRACEABILITY_MATRIX.md) · [Backlog](../design/FUNCTIONAL_WIRING_BACKLOG.md) · [Release](../RELEASE_PROCESS.md) · [Evidence runner](../../tests/compass-pilot/run.mjs)
