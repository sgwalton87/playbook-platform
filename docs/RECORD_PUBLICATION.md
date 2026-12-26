# Digital Scholar Record publication

Playbook OS Engineering and Privacy · December 17, 2026

Related documents include the [database handbook](DATABASE.md) and [architecture](ARCHITECTURE.md).

In the Verification Review Center, use Public Record review to record a verified adult eligibility decision or verified guardian authorization from a completed private case. Provide the existing case UUID and expiry. Retain identity and guardian documents only in the restricted case. An active verification reviewer may approve a public-safe label against an owned active source, or withdraw approval when the case changes. Service hours use the verified volunteer aggregate, including zero. The command records the reviewer and case reference in the private audit table. It grants no reviewer role or table access.

The Scholar previews eligible values and confirms the exact selection for the public audience. The database compares the confirmation with current values. A revised selection retires the previous link. Withdrawal stops delivery. Signed-out recipients receive only current selected values and no underlying access. Opaque links are unlisted, uncached and excluded from indexing. Display names require separate public-profile consent and a designated reviewed value. Private legal names, notes and source identifiers stay private.

A source fingerprint ties approval to the current eligible activity, achievement or public-profile consent. Changed or withdrawn sources stop delivering their previous approved value. Reviewers must withdraw eligibility if the verified case is revoked, and issue a fresh decision when authority changes.

## Featured achievement provenance

Shared Record links show a safe source category and the UTC review date for selected service, leadership, skill, work, and project claims. These dates describe the review of the approved source revision. They do not assert when the underlying activity took place. The publication date comes from the stored confirmation timestamp. A stored engine version identifies the rules used when the publication was created. The UI displays dates without exposing the underlying precise timestamps.

Existing published outputs retain their stored metadata. Earlier approvals or publications with no trustworthy review date or engine version show that information as unavailable. Reopening an unchanged link does not rewrite its metadata. A new selection creates a new publication under the current engine version.

The same reviewed-field selection, audience authority, and current-source check decide what can be read. Withdrawal or a changed source removes the previously approved value and its provenance. Recipients receive no source identifiers, private links, or additional fields from the underlying evidence.

The preview discloses the added metadata before the Scholar agrees to
`record-public-provenance-v1`. Existing `record-public-v1` links keep their
previous disclosure scope. Reconfirmation under the new version creates a
fresh link and retires the previous link using the existing publication rules.

## Link retirement · December 26, 2026

Records Engineering and Privacy own the [account check](../supabase/migrations/20261226162500_active_record_publication.sql). A public Record requires an active, onboarded learner outside the Founder and Admin roles. Deactivation and learner pathway changes retire the current link. Restoring access alone does not restore sharing. The learner can confirm a fresh selection if still eligible. Existing withdrawal and reviewer controls remain in force.

The [recipient checks](../tests/unit/public-profile/shared-record-access.test.ts) use fictional accounts and a disposable database. The route returns the same unavailable page for a withdrawn or expired link and keeps upstream error details private.
