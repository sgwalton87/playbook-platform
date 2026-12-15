# Money Lab · release candidate
Engineering owns release and rollback. Learning owns the workshop. Updated December 15, 2026. [Architecture](../ARCHITECTURE.md) · [Database](../DATABASE.md) · [Checks](../../tests/money-lab/README.md)

## Scope

From College Application Playbook, open the workshop. A founder or admin creates one room and shares the code from Invite students privately. Up to 60 onboarded learners enter it in their own signed-in sessions. Select Bingo or Team Quiz under Activity. Pause and use Facilitator tools to close. Refresh in the same tab and select Resume to restore a seat. Keep the original code available privately during enrollment. A host refresh loses the displayed code. Do not share the code beyond the class. Anyone with an eligible account and that code can join within 15 minutes. Close a compromised room and start another.

Printed and digital cards share the existing Playbook mark. Practice cards flip on tap or keyboard. Game reveals respect reduced motion. The optional narrator uses original scripts and local synthetic audio. The host controls the shared activity and sees the full key. Signed-in learners see a green clue and receive the solution on grading. Correct and incorrect add or subtract the tile value once. The host can adjust scores separately. Each room deals up to 60 distinct shuffled Bingo layouts. The offline practice file includes solutions. This version supports no graded assessment, mandatory enrollment, individual seat removal, learner record updates, additional facilitator roles or public leaderboard.

## Release gate

Keep NEXT_PUBLIC_MONEY_LAB_ENABLED unset until independent head review, hosted migration review, curriculum, name and media rights, access, privacy, accessibility and cost review. Provision a new 32-byte random server-only MONEY_LAB_ROOM_SECRET encoded as lowercase hex. Store only the SHA-256 digest of that exact 64-character string in money_lab_access via a protected parameterized operation. Never put the token in logs, the browser or a public environment variable. Use existing plans only. Verify room polling and audio transfer against remaining quotas with the planned class size before authorizing traffic. Confirm the operational owner for failures, expired-room cleanup and reporting. Stage the reviewed migration before enabling the flag at build and runtime. Reconcile with the current production baseline and exclude unrelated main changes. Verify logged-out denial, two eligible test accounts, cross-room denial and close on the exact staged build. No live student records for testing.

## Rollback

Stop new sessions, close existing rooms, unset the flag and restore the prior deployment. The new table has no effect on prior clients. Retain RLS and coordinate deletion of abandoned rows with the privacy owner. No rollback of the course, achievements or credentials is required.
