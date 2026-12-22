# M40: Credential review packet readiness

**Purpose:** Classify a current notice and response packet for a human review queue without granting a decision or changing a credential.
**Owner:** Playbook Learning Operations and Playbook Engineering
**Updated:** December 18, 2026

The [classifier](../../lib/scholar/credential-review-readiness.ts) takes only a server-resolved notice revision, trusted receipt summary, clock, accommodation hold and response disposition. It does not accept learner names, contact details, evidence contents or message bodies. A pending accommodation or unread response puts the case on hold after the deadline, not just before it. A disputed or unavailable notice remains a hold. A missing response lookup is explicitly unknown, not confirmation of silence. A receipt from the future or without a positive response interval is invalid. A review tied to an older notice revision, or predating access to the current notice, cannot satisfy the current revision. Even an early reviewed reply does not shorten the allotted response window.

The result only describes whether a person can take up the packet for review. No app route, worker, sender, database or permission grant is connected. Before a caller can be added, it must derive the current case and evidence from authorized storage, approve localized copy, define missing-versus-none handling (unknown must hold), and show the result only to staff already assigned to the case. Before any credential decision, recheck the packet in the same transaction as authority, conflict and current revision checks. Do not cache this classification as proof or infer an approval from silence.

Related: [release gates](../RELEASE_PROCESS.md) and [readiness tests](../../tests/unit/learning/credential-review-readiness.test.ts).
