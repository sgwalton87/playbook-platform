# Learning Record after credential withdrawal

**Purpose** Keep a withdrawn completion and its course badge out of fresh learner reads while preserving evidence, coins and XP.
**Owner** Playbook Learning Operations and Engineering
**Updated** December 22, 2026

## Isolated verification for M36 and M40

A career goal is a draft. Only a learning credential returned by the owner query can show verified completion. The [visibility migration](../../supabase/migrations/20261222031500_learning_credential_visibility.sql) adds a nullable final withdrawal timestamp. Existing rows retain their prior state. A restrictive SELECT policy hides withdrawn credentials. Course completion badges require a visible credential for the same learner and course. Other badges keep their existing visibility. Replaying completion updates evidence without clearing withdrawal.

Run the [transactional fixture](../../supabase/tests/learning_credential_visibility.sql) only on a disposable database after migrations. It exercises completion retries, evidence, cross-account denial, simulated final withdrawal, unrelated badge retention and reward invariance. The [read test](../../tests/unit/learning/withdrawal-read.test.tsx) separately supplies simulated database responses to the Record route and certificate page. It checks a fresh read, not an already-open tab.

## Release limits

No decision endpoint, automatic withdrawal, permission grant or live data change is included. A notice, proposed decision or expired response window must never set the timestamp. Follow [review readiness](CREDENTIAL_REVIEW_PACKET_READINESS.md) and [notice requirements](CREDENTIAL_NOTICE_REHEARSAL.md) before any operational workflow. Do not use this fixture on preview or production.

Before rollout reconcile course badges without linked credentials, check privileged readers and cached views separately, and verify a learner session on the approved host. Prior downloads and completion receipts are outside this read filter. Roll back application changes while retaining the restrictive policies. Removing them could redisplay withdrawn evidence.

## M16 release integration • December 22, 2026

The [owner-scoped view](../../supabase/migrations/20261222110000_resume_learning_proof.sql) checks the course completion counts, matching badge and processed Playbook completion event under existing row policies. Playbook Learning identifies the system that recorded completion. It cannot certify a school, outside issuer or supervising adult. Personal achievements remain self-reported. Course references distinguish equal names and dates. Unofficial résumés carry no Playbook seal.

Deploy the visibility migration exactly once before the view. Check migration history for #543 on environments following main. Before enabling, reconcile unmatched badges and course receipts and verify two controlled learners on an isolated hosted project. Without the view the résumé request fails closed. Roll back the résumé client and endpoint together, preserving withdrawal history and restrictions. The disposable SQL checks use transaction-local identities, not live signed-in sessions.

## Candidate compatibility

The [legacy rehearsal](../../.github/workflows/database-certification.yml) must stage the [résumé proof view](../../supabase/migrations/20261222110000_resume_learning_proof.sql) outside the pre-upgrade database until the credential withdrawal column exists. Apply the view inside the same transaction after the visibility change. The owner export supports both activity schemas. Only a missing volunteer hours column can select the pre-upgrade projection. Other database errors stop the export.

The Record menu preserves a machine-readable JSON download and a PDF preview. Owner changes and page hiding invalidate both. The isolated database fixture covers SQL visibility. Independent hosted sign-in, private file readback and a review of the deployed migration history remain separate requirements.
