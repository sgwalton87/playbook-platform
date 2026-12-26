# Playbook OS Database Handbook

## Active profile edits · December 26, 2026

Database Engineering owns the [QA proposal](../supabase/migrations/20261226051000_active_profile_edits.sql) and [isolated PostgreSQL cases](../tests/unit/onboarding/role-editor-access-loss.test.ts). No hosted schema was changed. The role and advanced editors call confirm_profile_changes. The proposed change requires an active owner and a supported public pathway when locking the row, before either applying a patch or replaying a receipt. Admin and Founder cannot use a public mode to submit edits. Null activity and empty or unsupported profile modes fail closed. The advanced editor keeps its narrower role list. The change preserves the invoker, existing grants, column restrictions and revision checks. A new public role or alias needs a matching SQL review.

On aa78246d the inactive Scholar save returned success under the synthetic owner-only policy. This demonstrates a missing check inside the function, without establishing hosted behavior. The corrected local PGlite run passed both cases. It covers all 15 canonical public roles and registered aliases, inactive and operator accounts, withdrawal of update permission, anonymous denial and retries. The test uses a reduced schema, simulated authenticated identity and no provider. Review the grants and historical profiles in the approved fresh and legacy environments before integration. This does not change T03 or authorize migration.

Local SHA-256 logs · initial `b92bd080d3a22e9cf2a23e67a7915b809667b5b56f79cd24187d1164370d056e` · final `fba8a4bfc134a1f791d0dc9b6d7aed6c6e13928c7a53eb82a3608ca655f36850`.

## Explicit invitation decisions · December 26, 2026

Database Engineering owns the [proposed change](../supabase/migrations/20261226033000_explicit_invitation_decision.sql) to the public invitation wrapper and private claim function. Both previously defaulted a missing decision to acceptance. The proposal keeps the signatures and replaces that default with null. The private function rejects null and unknown decisions before locking or changing a row. The migration checks for the expected default and guard or wrapper text, and stops on a mismatch. It reuses the installed function definitions without replacing existing grants. No shared migration or backfill was performed.

The [disposable PostgreSQL test](../tests/unit/invitations/explicit-decision-db.test.ts) loads the wrapper from 202608160017 and the private implementation from 202608160067. It exercises both as an authenticated fixture with minimal tables, stubbed identity and simulated recruiting eligibility. It checks omitted, null and invalid input, exact directory ownership, explicit Family approval, pending Mentor validation, decline, duplicate rejection, resulting rows and anonymous wrapper denial. This does not certify the complete schema, live authorization, concurrent claims or expiry. Verify the installed definitions and privileges against the isolated target before any future migration. Keep claims on hold if compatibility fails. Never restore automatic consent as a fallback.

## Learner financial privacy · December 21, 2026

Playbook OS Engineering owns the [disabled storage layer](../supabase/migrations/20261222042500_learner_amount_privacy.sql). Private amounts are separate from courses, reward balances, Workshop Finance and the Scholar Record. Each immutable snapshot has one owner. An owner can authorize a single snapshot for one named family member or mentor until a finite deadline. The composite foreign key prevents a consent record from referencing another owner’s amount. The recipient index supports scoped reads. Row security checks the caller, role, live relationship, profile activation and blocks. Withdrawal removes only the consent. Blocking in either direction invalidates all prior grants for the pair. Removing the block requires a fresh owner grant before sharing can resume. A partial unique index permits a new decision while retaining invalidated rows. Grants and blocks take the same transaction lock per pair. A private event log indexed by consent ID and time records grants, withdrawals and invalidations without amounts or block direction. The block trigger runs even with finance disabled. Check concurrent transactions, account deletion, audit retention and block latency before any hosted migration.

There is no public API or runtime grant. The [disposable test](../supabase/tests/learner_amount_privacy.sql) temporarily grants access inside a rolled-back transaction using fictional cents. Never run it on a linked project. Keep finance off. Before activation require age and guardian safeguards, retention and audit review, an authenticated consent interface, explicit decisions about relationship and account reactivation and hosted schema reconciliation. Roll back by leaving access disabled and retaining private tables.

## Workshop activation · December 20, 2026

Apply [the active profile check](../supabase/migrations/20261221013500_money_lab_active_profile.sql) after the original Money Lab room migration and before enabling the workshop. Every room operation requires an explicitly active profile. A missing or unset activation denies access. The function retains the existing server capability, authenticated grant, host checks and room rows. The application still enforces course, membership and learner rules. Keep the feature disabled on rollback. See the [release plan](releases/money-lab.md).

## Purpose
This handbook documents database conventions, schema responsibilities, security expectations, and migration practices for Playbook OS.

## Portfolio sharing and optional media · December 22, 2026

Playbook OS Engineering maintains this check to keep account blocks in effect when the album table is optional.
The [optional media migration](../supabase/migrations/20261222150000_optional_media_summary.sql) requires the existing
[block helper](../supabase/migrations/202608180100_messaging_block_user_authority.sql). On a combined install,
apply migrations in timestamp order so the earlier portfolio block migration runs first.
The replacement resolver checks both directions of a block before reading a profile or counting media.
Existing rules for anonymous links, expiry and withdrawal still apply.

Run the [portfolio preflight](../supabase/tests/portfolio_share_authority_preflight.sql) on a disposable database.
If validation fails, stop rollout. Keep the block check when reverting application code.
For an already applied migration, use a separately reviewed forward migration and preserve the original history.

## Verification reviewer revocation · December 20, 2026

Migration `20261220173500_active_verification_reviewer.sql` requires an active profile in addition to existing operator authority on every reviewer check. It preserves active legacy administrator designations and changes no profile rows or shared operator rules. The predicate remains private. Keep this restriction if the UI is rolled back. Confirm active access and denial after deactivation in disposable Database Certification before rollout.

## Shared contacts and blocks · December 20, 2026

The [shared contact migration](../supabase/migrations/20261221034000_network_shared_contact_blocks.sql) follows supervised group consent and the mutual count migration. Both people must have an unblocked connection with the shared contact. An otherwise visible member remains visible with zero mutual connections when the last shared contact is blocked, and leaves suggestions. Unblocking restores eligible counts without rewriting relationships. RPC signatures, grants and supervised group exclusions stay unchanged. The [network preflight](../supabase/tests/network_mutual_connection_counts_preflight.sql) checks all four directions. Keep this migration off the legacy production schema until the dependencies are installed. To revert, restore both previous private function bodies from the two preceding source migrations without replaying their other statements.

## Mentor directory blocking · December 17, 2026

The [mentor directory block policy](../supabase/migrations/20261217185000_mentor_directory_block_authority.sql) removes searchable support directory rows from authenticated list and direct reads when either account has blocked the other. The policy uses the caller's session and the existing block predicate. Owners retain access to their unpublished directory evidence. Unrelated viewers retain access to searchable rows. Removing a block restores matching only if the directory entry is still published and no reverse block remains.

The [Network and Feed block migration](../supabase/migrations/20261217195300_network_feed_block_authority.sql) applies the same bidirectional block check to Network suggestions, new connection requests and acceptance of pending requests. Recipients can still decline a pending request. The canonical authenticated comment read policy hides replies from blocked authors even when an unrelated account owns the parent story. The parent story's visibility and report access remain governed by their existing policies.

## Returning profile confirmation · December 20, 2026

Playbook OS Engineering maintains the [profile initializer](../supabase/migrations/20261220233400_qualify_profile_confirmation.sql). The Auth callback invokes the public wrapper after sign-in. Existing profiles need qualified column references so the verification status output parameter cannot shadow the stored value. This forward correction preserves the original signature, search path, access checks and grants. It does not install Auth triggers or rewrite profile rows.

The [local regression](../supabase/tests/returning_profile_confirmation.sql) uses the existing profile preflight transaction and reproduces the managed signup trigger when absent. Test confirmation twice and reject a conflicting role. The fixture rolls back. Before release compare the target function with the migration. The observed hosted implementation already qualifies the columns.

## Record accomplishment stories · December 17, 2026

The [Record accomplishment migration](../supabase/migrations/20261217172000_feed_record_accomplishments.sql) adds four RLS-enabled private relations. Feed Record stories have one consent receipt keyed by Scholar and intent. The receipt records the exact approved fields and audience snapshot. Recipient grants bind each Friend to the current reciprocal Network edge IDs and block revision. A block revision changes on every new block and persists through unblocking. Current-story, author and recipient indexes support read and withdrawal checks. Foreign keys tie receipts and grants to the story and to the appropriate Scholar profiles.

App roles receive narrow RPC access. They have no direct table privileges. Preview creates no story or receipt. Confirmation validates the current source, audience and consent before atomically creating both. A matching retry returns the stored story, and changed intent is rejected. Private reads check the caller's current session, source revision, and any governing Friend grant. Public reads additionally require the same active publication authority that the Scholar used to confirm the story. Removing a source, withdrawing authority, losing a Friend edge or withdrawing the story takes effect at the read boundary. The direct route is uncached and unindexed.

Owner management uses a separate, session-gated listing with an owner-bound cursor. It can withdraw stories beyond the recent Feed window. When recipient authority no longer permits a story's fields, management returns the story identifier and audience without those fields.

The [Feed group authority migration](../supabase/migrations/20261217182000_feed_story_group_authority.sql) adds two private RLS tables for purpose-bound group approvals and time-bounded membership generations. Only the designated steward can invite or remove members and grant or revoke publishing. Members explicitly accept invitations through their own session. Group creation, steward designation and retirement remain governed private database operations. Ordinary app roles have no direct table grants. Members can list their own invitations and memberships. Group membership grants neither Inbox nor support access.

Profile deletion removes all of that Scholar’s Feed group membership generations, including ended memberships. Deleting a steward retires their groups, clears the steward and advances the authority epoch in the same transaction. It preserves an existing retirement date and keeps the group identifier for existing consent receipts. Those groups cannot be reassigned or reopened. Future sharing requires a newly governed group and fresh member consent.

The consent receipt captures only currently opted-in members, the publishing grants and the existing block generations. Each recipient read requires an original, still-current membership and publisher grant in an active group. A new membership or restored publisher grant requires fresh consent. The same gate is used in Feed and direct reads. Revocation may leave another independently valid selected group in effect. Ordinary Feed posts and existing Record story audiences retain their existing rules.

## Public Digital Scholar Record · December 17, 2026

The [publication migration](../supabase/migrations/20261217154200_record_publication.sql) adds four RLS-enabled private relations. The record_publication_authority table attaches verified, expiring eligibility decisions to one Scholar profile. The record_publication_values table attaches a reviewed value and source fingerprint to the owning profile and source. The record_publications table binds an opaque link and exact confirmed selection to that profile and decision. The record_publication_reviews table preserves the internal case reference, reviewer, decision and timestamp. Partial unique indexes enforce a single current eligibility decision and share per Scholar and a single current approval per source and field. Revoked rows remain available for audit. Foreign keys enforce profile ownership, and the live source check enforces source ownership.

The [provenance migration](../supabase/migrations/20261218041306_record_publication_provenance.sql) records the review time on approved publication values and the engine version on each new publication. Existing rows keep nullable metadata. The provenance consent version permits disclosure of the reviewed label and recorded dates and version through the existing public projection, subject to current publication and source authority.

Anonymous, authenticated and service-role principals have no direct table privileges. Only an active verification reviewer can record or revoke a verified adult or guardian decision or a reviewed value using the audit-backed command. Reviewers record findings from an already reviewed private case. A self-entered date of birth is insufficient. The reviewer cannot publish for the Scholar. Owner-only RPCs enforce current learner role, actor identity and exact selection consent. Signed-out callers can only resolve a current opaque link and receive the current approved field names and values. Stale source fingerprints, a revoked decision and withdrawn links stop delivery. The HTTP resolver is unlisted, excluded from indexing and uncached.

Use the [publication review workflow](RECORD_PUBLICATION.md) before enabling live publication. Retain decision and consent history during rollback.

## Story access and withdrawal · December 16, 2026

The [withdrawal migration](../supabase/migrations/20261216214000_feed_withdrawal.sql) adds restrictive row-level security to authenticated feed reads. Existing grants still apply. Owners retain their existing access. Other signed-in readers need a visible public post and no block in either direction. Anonymous readers retain access to intentionally public, visible posts.

New uploads use private `story-images` (JPEG, PNG, WebP up to 10 MiB) and `story-videos` (MP4, WebM, QuickTime up to 50 MiB). Only authenticated clients can insert under their own `<account UUID>/feed/<post UUID>`. Clients cannot read, sign or replace these objects directly. The server-only reader checks viewer access, visibility, moderation and the exact post reference before each full or partial response. It disables caching and never returns a storage URL.

The restrictive INSERT policy denies new uploads to `feed-videos` and the feed namespace in `photos`, while preserving owner gallery uploads. It grants no access. Existing public URLs remain a migration risk. Follow the [withdrawal checklist](STORY_WITHDRAWAL.md) before release and keep private buckets closed during rollback.

## Compass deferrals and application support dispatch · December 17, 2026

The [Compass and dispatch migration](../supabase/migrations/20261218070000_compass_deferrals_and_support_dispatch.sql) creates two private tables with row-level security and no direct grants to application roles. Each table has a composite primary key beginning with the owner ID. Owner deletion cascades to both tables.

A deferral stores one timestamp per owner and Compass action. The authenticated RPC checks current learner authority and the session owner, and limits scheduling to a future date within 365 days. Deferrals do not grant Record access or trigger delivery.

Application support preserves the original submission payload and checks current workspace and supporter authority before claiming dispatch. The private claim permits one outbound attempt per owner and request key. A confirmed delivery returns its saved receipt. An ambiguous delivery remains unconfirmed and can be checked with the same key. Existing requests are backfilled conservatively because a legacy pending row may already have been sent. An operator must reconcile an ambiguous receipt before any manual resend. Apply the migration before releasing the updated support route and Compass controls.

## Network actions · December 17, 2026

The [network dashboard](ARCHITECTURE.md) uses the existing invitation manager. Its pending view reads only the authenticated learner’s pending support invitations in pages of 20, without invitation codes or tokens. Responses are private and uncached. Withdrawal still uses `withdraw_own_support_invitation`. The existing support request endpoint checks workspace ownership and active task permission on submission.

The [network choice migration](../supabase/migrations/20261218051822_network_action_choices.sql) creates `private.network_action_choices`. The composite primary key indexes one row per `(owner_id, action_key)`. The owner references `auth.users(id)` with cascading deletion. Rows store the current choice, one prior choice for undo and a revision UUID. They contain no recipient, message or free text.

Row-level security is enabled. Public, anonymous and authenticated callers have no direct table grants. Only the authenticated application role receives execution grants on the invoker RPC `public.network_action_choice` and its private security-definer helper. Both use an empty search path. The helper derives the owner from `auth.uid()`, rejects a different owner or incomplete learner onboarding and restricts the action and command values. Writes lock existing rows and require the expected revision. A concurrent first insert cannot replace an existing decision. A choice neither sends a request nor changes support permissions.

Apply the migration before the [decision controls](ENGINEERING/NETWORK_ACTION_CHOICES.md). For rollback, remove the control and revoke execution on both functions while preserving saved choices.

## Profile editor revisions · December 14, 2026

Apply `20261214230000_confirm_profile_changes.sql` before the role and advanced editors. The invoker command uses existing row and column grants. A profile trigger rotates the revision on material changes, including direct edits. Last seen, timestamp and avatar changes are excluded because the form does not save them. Existing rows start with a null revision. An explicit save sends owner, source, revision and a per-edit retry key. A private receipt retains a digest, time, actor, revision and source and cascades on account removal. The private schema must stay outside the REST exposure list. Receipts support replay and are not evidence of identity or legal consent. Revert the app before revoking execute on the new command. Keep revisions and receipts for review. Existing onboarding and avatar workflows remain separate.

## Scholar activity baseline

Playbook OS Engineering · December 16, 2026

[The Scholar activity migration](../supabase/migrations/20261217051000_student_activities_baseline.sql) creates `student_activities` for a clean database. Each row belongs to one Scholar profile and keeps a stable activity UUID, name and fractional or unknown hours. Transcript and the portfolio assembler read the owner-scoped relation. Record export retains each activity UUID, name and hours and excludes private reflections. When total hours are absent, the export uses the recorded volunteer hours, matching Transcript. A recorded total of zero still takes precedence. The owner-and-ID index supports export pagination, and the owner-and-time index supports portfolio ordering.

Row-level security permits reads by the owning onboarded learner. Anonymous and client write privileges are absent. Nothing in this migration grants ingestion or verification authority. A pre-existing relation stops the migration. Before applying it to such an environment, reconcile the schema, read policies and activity identifiers under separate review. If rollback requires restricting access, revoke the authenticated SELECT grant without dropping activity rows.

## December 20, 2026 activity upgrade rehearsal

Playbook OS Engineering maintains this disposable test to check upgrades from an empty nine-column student_activities table. Use Database Certification with legacy_activities enabled on a revision containing the December 20 migration set. The default certification continues to test a clean replay. The rehearsal reproduces owner access and a pre-existing auth.users relationship, substitutes the guarded ALTER for the baseline CREATE and tests publication provenance. It refuses to migrate a populated activity table. The SQL requires a single transaction. It retains the auth.users foreign key and adds a profile foreign key. Authenticated clients retain owner-scoped learner reads, with direct writes revoked so clients cannot assign verification. No real records are copied.

Before any hosted upgrade, inspect current grants, writers, triggers and migration history. The evidence-listing permission fix was already applied to Playbook OS. The baseline includes that revocation and three equivalent patches. The 30-file upgrade uses four separate owner policies for activity rows. The localhost-only [dispatch check](../scripts/qa/legacy-dispatch.sql) tests the actual backfill against a pending request and a fresh request, then rolls back the fixture and migration before normal replay. No provider delivery is attempted. Validate other schema differences and recovery options under the [release process](RELEASE_PROCESS.md).

## Reviewed achievement revisions

Apply `20261214220000_revise_achievement.sql` after reviewed creation. The signed-in learner supplies the saved timestamp and a unique request ID. The command locks the active parent and achievement, checks consent and stores a private digest receipt. Concurrent stale edits fail. Direct learner updates and deletes are blocked. A revision invalidates existing issuer matches. Removal hides the achievement and timeline entries while preserving underlying history. This is not permanent erasure. On rollback, revert the UI first and revoke execute on both revision functions. Keep receipt history and restrictive policies.

## Ownership
Owned by Playbook OS Engineering. Database changes that affect privacy, RLS, or production operations require platform review.

## Last Updated
December 16, 2026

## Related Documents
- Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md)
- Release process: [RELEASE_PROCESS.md](./RELEASE_PROCESS.md)
- Decisions: [DECISIONS.md](./DECISIONS.md)
- Agent rules: [../AGENTS.md](../AGENTS.md)

## Playbook Data Architecture
Playbook data architecture follows this durable value chain:

Playbook Record™

↓

Scholar Record™

↓

Evidence

↓

Trust

↓

Opportunity

↓

Outcomes

The database should preserve the raw facts, relationships, events, and evidence required to make this chain trustworthy. Presentation models may change, but canonical records should remain stable enough to support new operating systems, intelligence layers, and future products.

## Playbook Record™
Playbook Record™ is the canonical internal data model for a person, their achievements, evidence, relationships, learning, opportunities, and outcomes.

Scholar Record™ is one role-aware presentation of that record. Future role-specific records should build from the same canonical foundation rather than creating disconnected profile models. This keeps Scholar, family, educator, mentor, institution, employer, and partner experiences aligned around one trusted source of truth.

## Starting Five Graph
The Starting Five graph records trusted relationships around a Scholar. It supports:

- Invitations
- Permissions
- Messaging
- Collaboration
- Recommendations
- Trust

Graph edges should define actor, recipient, role, status, scope, timestamps, and revocation behavior. Relationship data should be auditable because it determines access to sensitive Scholar information.

## Shared-group message reads

Existing conversation and attachment read policies use current conversation authority and the bilateral user block. During an active block, group participants cannot read each other's authored messages or attachment metadata through the database, and the private Storage policy follows that metadata decision. Read receipts omit hidden messages and exclude blocked participants from the corresponding read counts. Ordinary group membership, sends and unrelated participants' reads continue. Reporting a group message by ID requires the same visibility before the governed reporting function updates or returns the row.

This boundary covers new reads and new Storage authorization. At the trusted group message delivery transition, the notification trigger excludes blocked sender-recipient pairs from new outbox rows. Pending, failed and digest group notices check the current bilateral block, recorded block intervals and current group authority before delivery. A denied notice is suppressed before it can become a new in-app notification. A member leaving suppresses their queued group notices even if they later rejoin. Previously issued Storage URLs and live presence remain separate.

The Inbox subscribes to an owner-only revision containing no message or block details. Block and group-access changes clear the rendered group snapshot before another authorized read, and stale responses cannot restore that snapshot. Supervised group response expiry also clears the visible data.

The supervised cohort adds private program, assigned reviewer, assigned adult, age review and consent records. Discovery and contact use distinct guardian permission and Scholar opt-in. New verification does not inherit choices, and affected participants lose access on revocation or expiry. The synthetic cohort is provisioned only by fixtures in the acceptance preflight. An assigned verifier can record completed verification or withdraw it, but cannot provide a participant's consent. A guardian preference exposes no message, Record, identity document or guardian contact details. Supervised programs require private groups. Anonymous group reads keep the existing public-group policy, and public identity projections omit supervised participants for other viewers. Membership departures invalidate the departing account and the affected supervised audience. Consent and Inbox views discard their cached data on invalidation and refresh at the next authority deadline. Group notices queued before a contact-consent withdrawal or review revocation remain ineligible after access is regranted, even when no delivery check ran during the interruption.

Ending a block records a private interval. Each group viewer must explicitly reopen available history before seeing currently authorized messages from the other participant. Messages recorded during any blocked interval stay hidden after reopening. The database uses its own insertion time for new group messages and keeps per-viewer reopen receipts private. Message, attachment, report and receipt reads continue to require current group authority.

## Evidence Model
Evidence is represented as durable proof attached to records, achievements, reflections, courses, applications, recommendations, and outcomes. Evidence examples include:

- Documents
- Photos
- Videos
- Certificates
- Reflections
- Links
- Verifications
- Artifacts

Evidence should strengthen the Scholar Record by making achievement more credible, portable, and useful for opportunities. Evidence records should capture ownership, storage reference, provenance, verification state, visibility, and lifecycle metadata.

## Trust Layer
Trust evaluates the quality and reliability of the Scholar Record using signals such as:

- Activity
- Evidence
- Verification
- Achievement
- Outcomes
- Community

Trust powers recommendations and opportunity readiness. Trust data should be explainable, auditable, and resistant to accidental inflation; high-trust records should be supported by evidence and verified relationships rather than engagement volume alone.

## Event Bus Data
Major actions should generate durable events. Future event-driven tables should capture actor, subject, event type, payload, correlation ID, source, created timestamp, processing state, and downstream delivery status.

Event data should support replay, analytics, notification delivery, trust updates, portfolio refreshes, recommendation recalculation, moderation review, and audit trails without forcing direct coupling between domain tables.

## Gamification Data
Gamification data should support authentic progress and verified achievement. Durable data structures should include:

- Coins
- Coin Ledger
- Coin Transactions
- Rewards
- XP
- XP Events
- XP Levels
- Badges
- Badge Awards
- Certificates
- Certificate Metadata
- Certificate Verification

Reward data must be traceable to a meaningful action, course, achievement, evidence item, milestone, or opportunity workflow. Ledger-style records are preferred for balances so history remains auditable.

## Future AI Tables
Future AI data structures should support:

- AI recommendations
- Prompt history
- Audit logs
- Reviewer feedback
- Recommendation outcomes
- Model metadata

AI tables should preserve provenance, input scope, output, model identity, safety category, reviewer decision, user action, and outcome state. AI records must never become unreviewable black boxes for high-impact Scholar recommendations.

## Database Principles
- Supabase Postgres is the system of record for durable product data.
- The Scholar Record is the primary product data concept.
- RLS must protect user-owned, Scholar-owned, relationship-owned, and institution-owned records.
- Migrations must be reviewed as production code.
- Database naming should make ownership, relationship, and lifecycle clear.

## Tables
The active schema is migration-defined under `supabase/migrations/`. The platform domains represented by existing migrations include:

| Domain | Representative data |
| --- | --- |
| Profile and onboarding | profiles, onboarding state, option selections, profile albums |
| Scholar Record and graph | Scholar identity, achievements, relationships, events, and graph edges |
| Applications | application workspaces, recommendation requests, documents, and progress |
| Support network | support relationships, support messages, actions, invitations |
| Community and social | comments, reactions, safety reports, blocks, mutes, events |
| Notifications | notification events, recipient preferences, delivery state |
| Rewards and economy | coin ledger, reward events, store redemptions, brand campaign data |
| Academic and athlete readiness | transcript-derived records, A-G progress, athlete OS data |

The `create_application_workspace_receipt` function inserts the workspace and checklist atomically under the caller's existing learner RLS policies. The existing unique index on `(scholar_id, idempotency_key)` serializes first inserts. A matching retry reads the existing row and checklist without updating them. Changed input and incomplete legacy receipts fail closed. Anonymous callers have no execution grant. See the [application workspace journey](integrations/PBOS-APPLICATION-WORKSPACE-JOURNEY.md).

## Relationships
Relationships should be explicit and enforceable:

- A profile belongs to an authenticated user.
- A Scholar Record belongs to a Scholar profile and may be visible to approved support roles.
- Support relationships connect Scholars to guardians, educators, counselors, mentors, coaches, or institutions.
- Application records belong to a Scholar and may include scoped recommender or advisor access.
- Events and notifications reference the actor, recipient, subject record, and lifecycle status.

## Indexes
Add indexes for:

- Foreign keys used in joins.
- `user_id`, `profile_id`, `scholar_id`, `organization_id`, and relationship identifiers.
- Status filters such as pending, active, archived, reviewed, unread, or delivered.
- Time-ordered feeds using `created_at` or `updated_at`.
- Unique invitation, share, or token lookup values.

Indexes should be named with the pattern `idx_<table>_<columns_or_purpose>`.

## RLS Policies
RLS exists because Scholars own their data, support roles receive scoped access, institutions receive delegated access, and administrators never bypass auditing. RLS is the database-level guardrail that keeps privacy and relationship boundaries enforceable even when application code changes.

RLS is required for sensitive tables. Policies should cover:

- Owner access for authenticated users.
- Relationship access for approved support roles.
- Institution access for scoped district, university, employer, or partner workflows.
- Admin access for moderation and operational support.
- Insert and update restrictions that prevent users from assigning themselves elevated permissions.

Every RLS policy should be understandable from its name and supported by application-level permission checks where workflows are complex.

## Migrations
- Place schema changes in `supabase/migrations/` with sortable timestamp names.
- Keep migrations idempotent where practical.
- Include indexes, constraints, and RLS policy changes with the table change they support.
- Never edit a migration that has already shipped to a shared environment; add a new migration instead.
- Document material schema changes in this handbook and release notes.

## Naming Standards
| Object | Standard |
| --- | --- |
| Tables | Lowercase snake_case plural nouns |
| Columns | Lowercase snake_case with explicit units or lifecycle state |
| Primary keys | `id` unless integrating with a required external key |
| Foreign keys | `<entity>_id` |
| Timestamps | `created_at`, `updated_at`, and domain-specific lifecycle timestamps |
| Booleans | Positive names such as `is_active`, `is_verified`, or `has_consent` |
| Policies | Verb and audience, such as `select_own_profiles` |
| Enums | Lowercase snake_case values grouped by lifecycle or domain |
| Functions | Verb-first snake_case names that describe the operation |
| Triggers | `trg_<table>_<event>_<purpose>` |
| Views | `vw_<domain>_<purpose>` for read models and reporting |
| Storage buckets | Lowercase kebab-case or snake_case names scoped by data class |

## Profile Schema
Profiles should represent identity and product readiness without becoming an unbounded data bucket. Profile-related data includes account identity, display fields, role selection, onboarding progress, contact preferences, and safe public portfolio metadata. Sensitive Scholar evidence belongs in dedicated Scholar Record tables.

## Role Schema
Role data should distinguish account role, relationship role, and organization role. A user can have more than one relationship to the platform, so role tables and permission helpers must support multiple scoped roles without overwriting a user's primary identity.

## Future Tables
Future schema expansion should prioritize:

- Evidence packs with media, verification, provenance, and expiration metadata.
- AI recommendation audit logs with model, prompt category, input scope, output, reviewer, and action state.
- Institution organizations and memberships.
- Outcome records for scholarships, admissions, internships, jobs, mentorship, and awards.
- Compliance audit logs for privacy-sensitive access.

## Operational Expectations
Database changes must pass migration review before release. Backfills need dry-run plans, rollback paths, and communication in [RELEASE_PROCESS.md](./RELEASE_PROCESS.md). Architecture implications should be recorded in [DECISIONS.md](./DECISIONS.md).

## Marketplace consent hardening candidate — October 20, 2026

Owner: Playbook OS Engineering. Purpose: preserve one canonical shares/outcomes consent boundary. Related: `supabase/migrations/20261021014458_marketplace_consent_hardening.sql`, `tests/unit/application-workspace/consent-database.test.ts`, `docs/MASTER_CHECKLIST.md`.

Local candidate only. This migration depends on the existing Marketplace shares/outcomes baseline. Sharing now requires the exact `marketplace-applicant-share-v1` consent version, a Scholar-owned submitted workspace, a matching published listing within its deadline (inclusive), and an active partner. The obsolete single-argument share RPC is removed; the UI must be released with the new two-argument contract. Existing active shares are revoked for fresh consent, without fabricating prior acknowledgements. Revocation works even after listing closure. Workspace row locks serialize share, revoke and human outcome updates. Re-sharing resets withdrawn outcome decision metadata; prior transitions remain in a private append-only client-inaccessible audit table. Public privileged getters/outcome RPCs delegate to private implementations through invoker wrappers. No direct client data grants are added.

Audit events retain before/after consent and outcome rows, including internal outcome notes; operator access, retention and deletion review remain launch requirements. This is transaction-level audit preservation, not tamper-proof storage against database administrators. Rollback must be reviewed; do not restore an old caller to bypass versioned consent or automatically reactivate revoked shares. No destructive down migration is supplied.

PGlite tests execute the baseline and candidate SQL in an isolated PostgreSQL fixture with substitute auth/authority helpers. They prove the tested function boundaries but do not replace full Supabase replay, actual production authority helpers, REST schema-cache verification, concurrency stress, hosted RLS certification or live browser acceptance. Full Supabase CLI replay is blocked here by unavailable Docker. No hosted migrations were applied.

## Invitation privilege closure candidate — October 20, 2026

Full isolated Supabase replay on PR 253 passed, then invitation preflight found direct client UPDATE/DELETE privileges. The prior hardening revoked UPDATE only and did not close all inherited/default or explicit column grants. Candidate migration `20261021021256_support_invitation_privilege_closure.sql` revokes PUBLIC/anon/authenticated table and column privileges, then restores authenticated SELECT/INSERT only. Existing policy-constrained invitation creation and private claim/decline RPC remain the canonical path. PGlite regression verifies denial of table/column mutation after deliberately broad initial grants. Hosted application remains unauthorized and unperformed.

## Achievement transaction candidate — October 21, 2026

Purpose: provide one atomic, retry-safe command against the existing Playbook Record graph. Owner: Playbook OS Engineering. Related: `20261021023624_achievement_atomic_command.sql`, `tests/unit/application-workspace/achievement-command-database.test.ts`.

The candidate `public.create_achievement_with_evidence(uuid,uuid,jsonb)` uses a security-invoker wrapper and a fixed-search-path private implementation. The authenticated identity must equal the requested owner. The private receipt table has RLS and no direct client privileges. Each owner/request identifier maps to normalized content and one achievement; identical retries return that achievement and conflicting content is rejected. The owner-scoped transaction lock serializes this command's record lookup and creation. Existing duplicate active records fail closed for reconciliation; this does not establish global record uniqueness across older write paths.

Record creation, achievement, evidence pack, optional evidence/reflection, timeline entry and receipt share a transaction. Malformed fields, unsupported keys, non-HTTP(S) links, invalid categories, inaccessible/deleted retry targets and inactive records are rejected. Tests execute the baseline graph and candidate SQL in isolated PostgreSQL WASM, exercise authenticated/anonymous grants, cross-owner denial and idempotency, and inject a final-stage failure to prove all earlier writes roll back. This is behavioral SQL evidence, separate from full Supabase migration/RLS certification and hosted application.

The RPC is deliberately not connected to the current form yet: the existing browser event bus runs further timeline, portfolio, trust and opportunity writes after achievement creation. Wiring only the RPC would leave those downstream effects outside the transaction and replay contract. That integration needs durable event delivery and per-handler idempotency review before the multi-request application path can be retired. The existing seven failure-propagation tests remain applicable. No migration has been applied to a hosted database.

Receipts retain a SHA-256 fingerprint of normalized content rather than copying reflection/evidence text. Achievement deletion clears the receipt reference; the retained request identifier rejects replay instead of recreating deleted content. Profile deletion cascades to receipts. Retention review still applies to this private command metadata; receipts are not another Scholar Record or public projection.

Certification follow-up: `supabase/tests/achievement_command_preflight.sql` now exercises late-write rollback, identical/conflicting retries, cross-owner denial and private receipt grants after the full migration replay in Database Certification. The same preflight was executed successfully in the local PostgreSQL fixture and rolls back all its fixtures. Full Supabase execution at the new review head remains a separate pending result.

## Hosted Marketplace convergence — October 21, 2026

Purpose: reconcile the confirmed missing hosted applicant schema without replaying unrelated historical migrations. Owner: Playbook OS Engineering. Related: `20261021025703_hosted_marketplace_convergence.sql` and consent database tests.

The new migration embeds exact, SHA-256-identified baseline and hardening SQL from the canonical shares/outcomes packages. It creates the baseline only when both applicant tables are absent, then installs versioned consent hardening in the same migration transaction. A partially present table pair or an inconsistent already-hardened schema fails closed. On a fresh full-chain replay the earlier migrations already installed both packages, so convergence preserves them. Existing shares in a legacy unhardened installation require re-consent as specified by the hardening package.

Behavioral PostgreSQL tests exercise both a missing-schema installation and an existing legacy active share, verify repeat execution against a hardened schema, require the current two-argument consent RPC and deny access to private audit history. This supplies an explicit hosted convergence candidate rather than rewriting historical migration records or inferring application from filenames. Apply only the tested candidate to the verified project, then inspect catalogs, grants and consent RPC contracts before application release. Do not replay the historical Mentor migration: it also replaces invitation functions that were hardened later. Mentor reconciliation needs a separate current-authority-safe package.

## Hosted college provenance constraint — October 21, 2026

Purpose: preserve college planning across the legacy hosted schema and current provenance/priority model. Owner: Playbook OS Engineering. Related: `20261021030623_college_provenance_constraint_convergence.sql`, `college-provenance-database.test.ts`.

Hosted college_list retained a named CHECK admitting only reach/match/safety/dream, while the canonical UI writes catalog/manual and the priority migration changes dream provenance to legacy/saved. The original flags migration failed and rolled back against that constraint. The Dream preference backfill had succeeded independently; keep those canonical rows and do not replay it to repair flags.

The candidate recognizes only the exact historical constraint or its own replacement. It retains all four existing admitted values and adds manual/catalog/saved/legacy. It refuses an unknown named constraint. Fresh schemas without the historical constraint are left unconstrained as before. It then runs the existing idempotent priority-flags package in the same transaction, preserving notes and independent priorities. Three PostgreSQL behavioral tests cover legacy conversion, permitted/rejected values, repeat execution, fresh existing priorities and unknown-constraint rejection. This changes no ownership, RLS policy, role or relationship permission.

## Mentor validation authority convergence — October 21, 2026

Purpose: restore the missing Mentor request/approval boundary while retaining current invitation and relationship authority. Owner: Playbook OS Engineering. Related: `20261021031303_mentor_validation_authority_convergence.sql`, `mentor_validation_command_preflight.sql` and Mentor database tests.

The candidate creates the canonical missing tables and bounded participant read policies. Direct request/approval mutations and the old direct Mentor relationship INSERT policy are removed; the existing private claim_support_invitation function creates pending requests unchanged. Public approval/finalization wrappers stay security invoker; private fixed-search-path commands validate the authenticated actor, accepted canonical invitation, active Scholar-scoped validators and request state. Finalization requires one active Parent/Guardian or Coach, or two distinct ordinary active validators. Candidate self-approval never counts.

Request locks serialize approval/finalization. Finalization locks validating relationships while rechecking the threshold. Repeated approval does not add a second vote; repeated successful finalization returns the existing active relationship, and retry after relationship removal cannot reactivate it. The fixed Mentor permissions remain view_progress/recommend_actions/support_tasks. No role verification, external-support permission, invitation function or broad Scholar-data access is relaxed.

Three local PostgreSQL scenarios cover privileged/ordinary thresholds, self/unrelated denial, source-invitation consistency, direct mutation denial, bounded reads, duplicate votes/activation and post-removal retry. The fixture verifies the existing claim function definition is unchanged. Full Database Certification additionally executes the real current claim → pending request → Parent approval → finalization/retry → governed revocation → denied reactivation path with synthetic local users and rollback. The relationship authority preflight now requires the governed commands and denies the retired direct Mentor insert path. Hosted application and live browser role evidence remain separate gates.

Certification follow-up found a real revocation boundary failure: the original public invoker could not SELECT FOR UPDATE/update a relationship through the closed RLS mutation boundary. The subsequent candidate keeps its response contract but moves mutation into a private, fixed-search-path participant-authorized command; unrelated IDs remain not-found, direct updates/deletes are revoked, and only the Scholar or connected supporter can remove access and clear permissions. Mentor integration now tests that actual governed revocation path, not a simulated administrative status write.

The corrected certification also requires the intended unique coin_ledger(scholar_id,event_type,source_id) index and closes direct community_events insertion/update/deletion, preserving governed definer command access. The index migration fails safely if existing duplicate keys require review; it does not delete or consolidate rewards. A read-only hosted duplicate-key count was zero. These additional authority candidates are not yet applied to production.

## Verified Mentor authority repair — October 20, 2026 (America/Los_Angeles)

Applied hosted versions: 20261021045516 Mentor validation convergence; 20261021045527 relationship revocation command; 20261021045532 certification authority boundaries. Post-application catalog/grant checks verified RLS, denied direct mutations, authenticated command availability, anonymous denial, valid reward uniqueness, and unchanged hardened invitation claim hash `95c52725c9e82e3f454a782af79c2981`. Accepted tree passed all 48 strict isolated DB gates in run 39546311769. Hosted catalogs are separate from runtime journey acceptance, which is not certified.

## Retained Brand Partner document folder — October 28, 2026

`20261028184949_brand_verification_admin_archive.sql` retains existing objects in the private `brand-verification-evidence` bucket. No copy or public bucket is introduced. Uploaders retain append-only uploads and an owner-scoped receipt RPC (`get_own_brand_verification_documents`); restrictive Storage policies deny them file reads, replacement, and deletion. Only the trusted stored `profiles.role` values `admin`/`founder` allow content reads.

`brand_verification_document_archives` records an immutable archive timestamp, actor, and required reason for each object. `brand_verification_document_events` records open requests and archive events. Both tables use RLS and admin-only reads; application clients have no direct mutation grants. Private guarded functions perform privileged metadata access, with public SECURITY INVOKER wrappers. The library RPC is bounded to 100 results per page and works after a review is approved or rejected. Opening a document checks reviewer authority again and logs the open request; the server then downloads through the same authenticated user's Storage RLS session.

A Storage trigger prevents deletion or moving existing verification objects, including privileged Storage operations. No application purge or expiration job exists. Archiving preserves bytes and excludes the file from new identity-approval evidence. Existing approved requests remain unchanged. Uploaders may submit new evidence instead of replacing a retained file. The 72-hour review target is separate from retention and access; reaching it never deletes or hides a file.

Release coordination: apply the additive retention and communication schema first, preserving legacy owner upload-list access. Deploy the matching app, then apply the separate admin-read cutover migration. The old uploader depends on owner Storage SELECT, so the restrictive read cutover must follow the app release. Rollback must account for retained documents and archive events; do not drop retained data.

## Evidence issuer authority · December 14, 2026

Playbook OS Engineering · ARCH-09 · [Isolated tests](../tests/unit/application-workspace/record-evidence-authority.test.ts).

Migration 20261214200000 adds private, expiring assignments for a single issuer and a single revision of evidence and its achievement. It grants no assignments and exposes no client provisioning path. Independent issuer vetting and assignment remain operational prerequisites. An organization reviewer or relationship label does not qualify automatically. Verify dependencies on the Record history migrations before rollout.

The assigned issuer calls decide_record_evidence to issue or permanently withdraw a decision. Only current_record_evidence establishes current trust for the signed-in owner. Historical reported status alone cannot establish trust. Revision changes, expiry, withdrawal, deletion, and archival remove current eligibility. Existing claim events retain the history under the previous retention rules. Assignment indexes cover issuer and evidence. Never restore self-verification as a rollback. Disable use of the new functions and preserve historical claims if a release must be withdrawn.

## Verification communication transaction — October 28, 2026

The human review command wraps the existing governed verification RPC and atomically writes applicant-facing context, private admin notes and an immutable communication payload with a derived account recipient. Additional information maps to an under-review request plus an explicit `needs_information` workflow state. Ten allowlisted reasons and six decline reasons are validated independently of the browser. Final approvals require current retained evidence, applicant declarations, human registration/safeguarding resolution and explicit scope acknowledgement. New submissions or changed declarations invalidate prior human review eligibility.

`verification_communications` uses per-action UUID idempotency, sender leases and queued/sending/sent/failed/delivery_unknown states. Clients cannot directly mutate it or read leases. SMTP acceptance, errors and attempts are recorded; uncertain delivery blocks blind retry. `verification_internal_notes` is admin-only; applicant-facing review context is separate and owner-readable. The sender obtains recipient email only through a guarded private helper; no client-supplied recipient is accepted. All public RPC surfaces are SECURITY INVOKER wrappers around private helpers with explicit auth and reviewer checks.

Release uses an additive compatibility phase followed by `20261028192445_brand_document_admin_read_cutover` after the app is live. See [the release sequence](releases/2026-10-28_BRAND_VERIFICATION_RELEASE.md). The original retain migration no longer removes legacy owner SELECT by itself. The final restrictive read policy still provides the requested admin-only content access.

Versioned consent is participant-owned and appended through `accept_verification_community_policy` (no client mutation/delete). `brand_registry_research_events` is an admin-owned, restricted append-only derived research audit: source URLs, time, status, model and conservative internal confidence; it never replaces `brand_partner_registry_reviews` human determinations. No automated expiry; governance retention/archive procedures apply.

## Reviewed Record achievements · December 14, 2026

Playbook OS Engineering · ARCH-10, ARCH-05, CSR-05 · [Authorization tests](../tests/unit/application-workspace/reviewed-achievement.test.ts).

The Record form submits a draft only on confirmation. Apply 20261214190000 after confirming the atomic command from 20261021023624 and the onboarded learner helper exist. The new invoker RPC uses the session actor and a private transaction with the existing actor/request primary key. Consent time and source are nullable on historical receipts. Replays do not backfill consent. Active learner ownership gates reads and the previous direct insert path and unreviewed RPC are closed. Deploy the UI and SQL together. Old clients must refresh. On rollback, restore the previous access rules only with explicit approval and retain the receipts. Downstream recommendation events remain best effort.

## Current evidence on My Record · December 14, 2026

Playbook OS Engineering · ARCH-09 and ARCH-10 · [Issuer and withdrawal tests](../tests/unit/application-workspace/record-evidence-authority.test.ts).

Migration 20261214210000 requires the active learner helper and the 20261214200000 issuer functions. It restricts direct Record access to active owners who completed learner onboarding and denies self-attested timeline writes. The security-invoker function reads the current evidence of one achievement through existing indexes and RLS. It returns only evidence titles and issuance times. No historical flag is accepted as proof. Each check reads fresh decisions. The screen labels results as a snapshot and clears them when hidden. No assignments or existing rows change.

### Operator views and cases · Dec 20, 2026
Playbook Engineering owns office_v1. The public invoker delegates to a private function with an empty search path and an active operator check on every call. It returns paginated allowlisted fields, counts or case command results. Private office_cases and office_history use RLS and revoke direct client access. Each create, claim or owner resolution adds an event atomically. Creation requires a UUID requestId. The unique (created_by, create_request_id) constraint allows one case per operator request. Retrying the same topic and trimmed subject returns the original success without another event. A different payload with that key fails. The form keeps the key in memory until confirmation, a change to the submitted details or navigation away. After reloading, check the queue before resubmitting. Claim and resolution retain their state and owner checks. No changes to profile grants. Never put personal information in case notes. Indexes support chronological review. Apply after schema compatibility and isolated testing, before the UI rollout. To roll back, revert UI and revoke execute while preserving case history. See [architecture](ARCHITECTURE.md).

## Assigned evidence decisions · December 14, 2026

Apply `20261214231000_assigned_record_decisions.sql` after the existing issuer scope migration. The issuer page lists the assignment reference, matching achievement and evidence titles, expiry and decision state only for the authenticated independent issuer. The existing decision function locks and validates the scope. Verify against independently provided records. No files, learner identifiers or notes are returned. Provisioning is separate. Roll back the page before revoking execute on both new list functions. Preserve all decision history.

### Current support access · December 14, 2026

Playbook Engineering · [Migration](../supabase/migrations/20261215001000_current_support_access.sql) · ARCH-02 and ARCH-10

Existing support conversations accept the explicit messaging permission or support_tasks for inbox access, reporting and notification checks. Creating a new support conversation and delegated application requests require the matching Scholar, active status, no end date and the support_tasks permission. A bound supporter ID takes precedence over the invitation email. Existing network and group checks remain in place. No row rewrite, new index or data deletion. Restore the previous policies and helper together only after an access review. This change does not recall previously downloaded files.

The support_relationships.permissions column stores JSONB. Use JSON.stringify for array operands of Supabase contains filters. Passing a JavaScript array directly generates PostgreSQL array syntax and breaks helper counts and support lookups.

### Foreground support context invalidation · December 16, 2026

Playbook OS Engineering · ARCH-02 · [Migration](../supabase/migrations/20261217012000_support_context_invalidations.sql) · [Foreground verification](SUPPORT_CONTEXT_FOREGROUND.md).

`public.support_context_invalidations` stores one signal per supporter. The UUID primary key and unique `supporter_id` each have a backing index. `supporter_id` references `auth.users(id)` with cascading delete. The `revision` counter starts at one and increments when a related support relationship changes. The signal contains the supporter reference and revision. It carries no Scholar identifier, permissions or relationship details.

Row-level security permits authenticated supporters to select only their own row by matching `supporter_id` to `auth.uid()`. Anonymous roles have no table access, and browser roles have no write grants. The private trigger function runs after inserts, updates and deletes on `public.support_relationships`. It updates the signal for each affected supporter. The migration adds the table to the `supabase_realtime` publication when that publication exists and lists tables explicitly. The foreground subscriber uses the signal to discard cached context and re-read current authority through the existing access checks.

### Assignment expiry in the issuer view

The open review queue removes expired assignments, cancels their confirmations, and checks the clock again before submitting. The server and database still enforce scope, issuer identity and expiry independently.

### Money Lab rooms · December 15, 2026
Learning Engineering owns [the workshop migration](../supabase/migrations/20261215010000_money_lab_rooms.sql). One transient JSON snapshot per room holds versioned game state, aliases, hashed room-specific memberships and distinct participation events. The host foreign key cascades on account deletion. Unique code digest, host and expiry indexes support enrollment and cleanup. RLS and explicit revocation deny browser reads and writes. The server grants no general table interface. Conditional updates by ID and revision serialize simultaneous marks and buzzes. Closing deletes the room. Access expires in two hours. The next creation deletes expired rows. Expiry is not guaranteed physical erasure at two hours. Before release, approve retention and any additional scheduled purge. No aid credentials or eligibility data belong here.

The money_lab_store function requires a signed-in caller and a separate server-only room capability verified against the singleton digest in money_lab_access. The authenticated Supabase session calls this fixed-function interface. No database-wide service key is used. The server verifies actor and membership before projecting a snapshot or accepting a command. Only a current operator may create a room and only its host may close it. Revoke access by disabling the feature and clearing its dedicated digest. Re-provision and redeploy in coordination with Engineering.

### Workshop accounts

Migration `20261215120000_workshop_finance.sql` adds an unexposed `workshop_finance` schema for the nonprofit. RLS is enabled with no client policies or table grants. The only API is `public.workshop_finance_command(text,text,jsonb)`, a security definer function with a fixed search path. The server presents a high-entropy capability checked against a SHA-256 digest in the singleton gate. Staff operations also check the session user against operators and the active admin/founder profile on every call. Guest, queue and scheduled operations trust the server capability. Keep that key out of logs, client bundles, SQL history and traces. Never expose the schema through PostgREST.

Partners own dated bookings and append-only notes. Unique contact, booking, signed reference and provider invoice constraints prevent exact duplicates. Each booking owns queue entries keyed by event and payment allocations keyed by provider ID. Notes, allocations and oldest invoice checks have lookup indexes. Row locks serialize submissions, decisions, invoice reservations and mail claims. Changes to historical payments hold reconciliation. No student joins, bank account values, OAuth credentials or signed files belong in these tables. The initial migration provisions no access. See [release procedure](releases/workshop-finance.md) for activation and rollback.

### Mentor Connect directory availability · December 17, 2026

Migration `20261218025000_mentor_directory_availability.sql` adds nullable `mentor_availability text` to `public.support_directory_profiles`. The check constraint permits `open` and `at_capacity`. Null means no status is listed, including existing profiles. The value is self-reported for new mentoring requests. The migration adds no schedule, index, or relationship.

`public.set_mentor_directory_availability(availability text)` updates only this column on the caller's already searchable profile. The fixed-search-path security-definer function binds the target to `auth.uid()`. It accepts null to clear the status and returns false when the caller has no searchable profile to update. EXECUTE is granted to `authenticated` after revoking default grants from PUBLIC, `anon`, and `authenticated`.

Directory reads keep the existing RLS and block policy. Mentor Connect excludes rows at capacity and displays availability for the remaining results. Direct table-write and publication policies are unchanged.

### Mentor Connect goals and meeting modality · December 17, 2026

The `mentor_goals` and `mentor_modalities` arrays on `public.support_directory_profiles` store the searchable profile owner's explicitly selected tags. Goals are academic planning, career exploration, and application preparation. Modalities are virtual and in person. Empty arrays mean unlisted. The table checks constrain allowed values.

The authenticated `public.set_mentor_directory_fit(goals text[], modalities text[])` command binds updates to the caller's searchable directory profile and normalizes duplicate values. The trigger clears both arrays when an entry is not searchable, so a new publication needs a fresh mentor selection. The existing directory policies continue to determine visibility and blocking. Scholar fit selections filter authorized results in the browser and are not stored.

### Operator views and cases · Dec 20, 2026
Playbook Engineering owns office_v1. The public invoker delegates to a private function with an empty search path and an active operator check on every call. It returns paginated allowlisted fields, counts or case command results. Private office_cases and office_history use RLS and revoke direct client access. Each create, claim or owner resolution adds an event atomically. Creation requires a UUID requestId. The unique (created_by, create_request_id) constraint allows one case per operator request. Retrying the same topic and trimmed subject returns the original success without another event. A different payload with that key fails. The form keeps the key in memory until confirmation, a change to the submitted details or navigation away. After reloading, check the queue before resubmitting. Claim and resolution retain their state and owner checks. No changes to profile grants. Never put personal information in case notes. Indexes support chronological review. Apply after schema compatibility and isolated testing, before the UI rollout. To roll back, revert UI and revoke execute while preserving case history. See [architecture](ARCHITECTURE.md).

### Private recommendation and scholarship rehearsal · Dec 21, 2026

Playbook Engineering owns migrations 20261222060000 and 20261222060100. All four private tables use RLS with no client policies. Direct access and execution are revoked from PUBLIC, anon, authenticated and service_role. Only the rollback-only disposable suite grants temporary execution. No API or provider is enabled.

* private.letter_invites binds two profiles and an expiring invitation to an existing active mentor relationship ID. The optional credential foreign key clears on deletion. The writer reads current evidence only after acceptance. The Scholar controls reference selection and cannot read the letter.
* private.letter_submissions uses the invitation foreign key as its primary key for one sealed submission. The cited ID supports a fresh validity check. private.letter_audit stores actions with an invitation and timestamp index. Withdrawal closes access while retaining the sealed row and audit for privileged review. No purge interval is authorized.
* private.scholarship_tracking uses profile and marketplace listing foreign keys as a composite primary key. The first safety flag timestamp survives retries. Outcomes are self-reported and private.

Keep execution revoked on rollback. Preserve history and reconcile retention and existing portal design before enabling access. See [test scope](ENGINEERING/PRIVATE_SCHOLAR_LIFECYCLE.md).

### Private plan revisions and credential excerpts · December 21, 2026

Playbook Engineering owns migration 20261222070000. Keep both functions disabled for runtime roles until privacy and release review. Both private tables use RLS with no client policies. Direct grants and function EXECUTE are revoked from PUBLIC, anon, authenticated and service_role. Only the disposable test grants temporary access and rolls it back.

* private.goal_revisions has a profile foreign key and a composite owner and revision primary key. Restores reference that same owner's history and create a new revision. private.goal_history serializes explicit saves by actor and rejects stale revisions. Its read projection omits the owner ID.
* private.resume_copies uses a UUID primary key, profile foreign key and an owner and expiry index. The credential ID array preserves selection order. private.resume_copy checks ownership and current standing at creation and again before returning the frozen sections. An expired or withdrawn ID cannot retrieve content. Requesting erasure withdraws access and records the first request time. This never certifies deletion or recalls prior exports.

The Journey comparison still clears on reload until account integration. No new download URL or runtime grant. Preserve records and keep access disabled for rollback. See [scope and release limits](ENGINEERING/SCHOLAR_PLANNING.md).

### Feed write session and profile checks — December 23, 2026

Owner: Feed and permissions engineering. The [write migration](../supabase/migrations/20261223191500_feed_write_session.sql) adds restrictive INSERT policies. The caller must still meet existing owner, path and bucket policies. The no-argument private predicate checks the current session, explicit active status and completed onboarding by caller ID. Null flags deny writes. Existing session and profile primary keys support these checks. No new table, index, read permission or client grant on data is required.

The [composer](../app/feed/page.tsx) rechecks identity before writing and after media upload. If the session changes mid-upload, a private object may remain without a post. Cleanup must follow the approved retention process. The [isolated tests](../tests/unit/feed/feed-write-session.test.ts) use synthetic identities and a minimal storage model. The migration does not establish age, role scope, audience consent or withdrawal. Keep public publishing on hold pending those controls and connected verification.

### Isolated Feed publication authority — December 23, 2026

Owner: permissions and safeguarding engineering. The [public sharing migration](../supabase/migrations/20261223192100_feed_public_authority.sql) requires a current, role-matched decision for public posts and story media. The private writer predicate uses the existing onboarded learner helper. Only Scholar, Scholar-Athlete and Transition-Aged Youth modes qualify for private text posts. The [Feed](../app/feed/page.tsx) and [public profile](../app/u/%5Busername%5D/page.tsx) use the caller-only eligibility result. An unavailable decision leaves public publishing disabled.

The private authority table stores a decision ID, actor, role, age band, verification, scope, consent, expiry and withdrawal timestamps. A partial unique index allows one unrevoked decision per actor. A separate private table binds each public post to the exact decision. The primary key supports post lookup and a decision index supports retirement. Clients and the application service role cannot issue decisions. The trigger records a binding in the same transaction as the post. A new decision cannot restore the audience of a revoked decision. Authorized owners retain their own timeline access subject to existing moderation and session controls.

**Release hold.** Only the [fictional fixture](../tests/unit/feed/feed-write-session.test.ts) seeds these decisions. No production issuer, trusted age source, consent intake or hosted withdrawal processor is connected. No existing post is automatically certified. Applying this migration would hide unbound historical posts from other viewers and prevent public writes until evidence exists. Review that transition before adoption. Check privileged projections, cached copies, group sharing, media cleanup and direct routes separately. Do not apply to shared databases.

### Self-service Feed withdrawal — December 23, 2026

Permissions engineering owns this [isolated migration](../supabase/migrations/20261223201500_feed_consent_withdrawal.sql). In [Feed](../app/feed/page.tsx), **Manage public Feed consent** retrieves only the signed-in owner's unrevoked decision ID. Review alone makes no change. Confirming calls a session-checked update matching the owner and that exact ID. A stale tab cannot revoke a newer decision. Publication eligibility is deliberately unnecessary for withdrawing. The update records the withdrawal timestamp and preserves history. There is no grant or reactivation operation.

The existing binding policy excludes affected posts from new audience reads. Owner history remains visible to the owner. The caller-only **my_shareable_feed_stories** lookup checks up to 50 story IDs per page against the current binding before offering Share. The [database tests](../tests/unit/feed/feed-write-session.test.ts) call the client helpers through a synthetic transport into PostgreSQL. The [interface tests](../tests/unit/feed/feed-audience.test.tsx) use mocked services.

This change covers Feed consent only. It cannot recall saved copies. Hosted transport, the approval issuer, public gallery projections, already-loaded pages, caches, media delivery and the legacy transition still need independent proof. Keep the shared schema unchanged.

### Public profile gallery — December 23, 2026

Community engineering owns the [public profile projection](../lib/feed/profile-stories.ts). The public profile derives gallery tiles from up to 50 author-matched, visible public Feed stories read with viewer permissions. Images must use the matching story media route. An owner preview additionally checks the current permission because an owner can read withdrawn history. Change notifications trigger a scoped reread. No public tile is built directly from a storage listing or change payload.

[Projection checks](../tests/unit/public-profile/profile-stories.test.ts) cover wrong owners, private and hidden posts, obsolete URLs and missing permission evidence. Older unbound photos no longer appear on this surface. Storage objects are unchanged. Previously issued direct links, open-reader invalidation and hosted enforcement still require separate verification.

### Public story revalidation — December 23, 2026

Community and permissions engineering own [public story reads](../supabase/migrations/20261223211700_public_story_read.sql). The two security-invoker functions apply the viewer's existing Feed row policies, moderation and the current per-story consent binding. Anonymous and signed-in readers can check an exact story and author pair or request up to 100 IDs. Owner history alone cannot authorize a public link. These functions add no tables, data writes or grant issuance.

The [permalink](../app/story/%5Bid%5D/page.tsx) rechecks on focus, account change and restored history. It links back to /news. Active readers [refresh](../lib/feed/usePublicStoryRefresh.ts) on a 25-second interval with a five-second allowance for an answer. Missing or uncertain results remove the affected public items. Private drafts remain available. Browser suspension and network scheduling make this a local target, not a delivery guarantee.

The [media handler](../lib/supabase/story-reader.server.ts) checks permission before opening storage and again before returning an image or video stream. It cancels an unopened stream on failed or uncertain permission. It cannot recall already delivered bytes, revoke an existing legacy storage URL or stop an already handed-off stream. The new public lookup is required for these readers. Missing procedures fail closed. Verify isolated schema compatibility, latency, request volume, browser lifecycle and two-reader withdrawal before adoption. No shared migration or hosted proof.

## Community safety during onboarding

2026-12-24 · Playbook Engineering and Consent · QA only, release review pending

The proposed [onboarding migration](../supabase/migrations/20261224001500_onboarding_safety_choice.sql) stores each decision with its owner, pathway, version, server time and receipt in `private.onboarding_safety_events`. An owner and descending sequence index locates the latest event. RLS is enabled with no direct client grants. The authenticated RPC checks identity, active profile, role and version and compares the previous receipt under lock. Selected context changes record an invalidation. Draft JSON and profile mirrors cannot substitute for an event.

The owner key cascades on profile deletion. Confirm retention and disposal with the privacy owner before adoption. Do not backfill from checkboxes. Coordinate the policy version in SQL and the client, upgrade both API callers, validate clean and upgrade paths and prove rollback compatibility in isolation before promotion. An older client cannot supply a receipt. Keep completion closed if the client and database disagree. See [the API contract](ARCHITECTURE.md#community-safety-during-onboarding).

## Role selection and retained verification

Database engineering · December 26, 2026

The [forward repair](../supabase/migrations/20261226021000_profile_selection_role_disambiguation.sql) replaces the private selector with the same signature, restricted search path, profile lock and execution grants. The old comparison used PostgreSQL CURRENT_ROLE in place of the saved pathway. A request for the same role could clear verification on an unfinished profile or be refused after completion. The repair compares the normalized pathway from the locked row. Selecting the same role leaves the row unchanged. A different role still requires unfinished setup and resets role verification.

[Disposable PostgreSQL tests](../tests/unit/role-os/selection-db.test.ts) load the historical wrapper, private selector and hardened normalizer before the new migration. They use a synthetic identity and minimal profile table. They do not certify the full migration chain, RLS, hosted recovery or production. No shared schema was changed. The frozen candidate remains separate. Require a new reviewed candidate and the applicable isolated release checks before adoption.

The public API stays compatible with the prior client. For application rollback retain the corrected selector. For database rollback rehearsal, restore the disposable pre-change snapshot, keep selections closed and repeat the same-role and locked-role checks before reuse. No data backfill or recovery of previously lost verification is implied.

## Record issuer account status · December 26, 2026

Records and Database Engineering own the [active issuer migration](../supabase/migrations/20261226162000_active_record_issuer.sql). It replaces the private list and decision functions while retaining their signatures, public wrappers, grants, independent scopes, revision checks and claim history. A missing or inactive profile now denies access with SQLSTATE 42501. The decision function locks the active profile for share before locking its assigned scope, so a concurrent deactivation and decision must serialize. It does not retroactively change a recorded verification.

The [disposable PostgreSQL test](../tests/unit/application-workspace/record-evidence-authority.test.ts) exercises the prior functions with synthetic accounts, then loads the proposed migration and verifies inactive and unknown status, recovery, issue, replay, withdrawal and stale evidence. Concurrent sessions and the full migration chain still require isolated validation. No shared schema changed. For application rollback retain this database guard. Rehearse database recovery only from a disposable pre-change snapshot with issuer operations closed.

## Record publication eligibility · December 26, 2026

Records Engineering and Privacy maintain the [publication guard](../supabase/migrations/20261226162500_active_record_publication.sql) and [consent lifecycle](RECORD_PUBLICATION.md). It updates the eligibility function and existing profile trigger. Changes to active status or effective learner role retire existing links, including a transition back to an eligible profile. Existing consent records and eligibility expiry remain immutable. This migration does not rewrite historical decisions or invalidate a token based on an unknown past status transition.

Keep the database guard for application rollback. For isolated database recovery keep sharing closed until restored decisions and withdrawals are reconciled. The [recipient fixture](../tests/unit/public-profile/shared-record-access.test.ts) uses the prior publication and provenance migrations with minimal synthetic dependencies. The full chain and hosted restore remain unverified.

## Media kit sharing eligibility · December 26, 2026

[Owner access migration](../supabase/migrations/20261226164000_media_kit_owner_access.sql) requires the active Record publication predicate. It locks the profile during direct creation, checks current owner eligibility on resolution and retires active NIL links on active status, onboarding, effective pathway or operator eligibility changes. A temporary Auth ban suppresses creation and resolution during the ban. It does not by itself revoke existing links. Owner withdrawal remains available. No historical status inference, data backfill, new table, RLS grant or index change. Existing profile ID lookup and owner-scoped share update apply.

Keep the guard on application rollback. During isolated database recovery reconcile revocations before reopening links. The proposed migration has only run in disposable PGlite. The [focused test](../tests/unit/portfolio-sharing/portfolio-share-creation.test.ts) uses a simulated block predicate, synthetic Auth and selected migrations. Full replay, concurrency and hosted recovery remain open.

### December 26, 2026 · Current reader eligibility

Community and Database Engineering own [the proposed aggregate correction](../supabase/migrations/20261226191000_messaging_current_reader_consent.sql). Preserve the existing read position, block intervals, history reopen rules, membership and message visibility predicates. For a supervised group, count a reader only while the existing contact predicate allows them. For support, email matching applies only while the relationship lacks an explicit supporter ID. Linking an ID ends the fallback. No changes to tables, indexes, historical rows or participant visibility. The function remains executable by authenticated callers only among the application roles.

The [disposable SQL tests](../tests/unit/messages/current-reader-sql.test.ts) reproduced five stale group counts and one stale support count with the previous projection, then passed all nine cases on the change based on cf8b2856. The tests exercise selected shipped functions in PGlite with synthetic tables, session, membership and block fixtures. They do not certify hosted behavior, production migration order or concurrency. No shared schema was changed. Keep the restriction during application rollback. Revalidate current-reader exclusions and dependent messaging tests before adopting a new database candidate.

- Initial log SHA-256 b6727c341df4e9819086fac47bc089eb160beb2942c5affe98bba3a1255a493e
- Corrected log SHA-256 c34d82b8bfe505b40fd9763719e56686ded6a6a0287932480f73cfb479bf3383
- Combined inbox regression run after the receipt changes, 35 overlapping checks. SHA-256 909b5733c29d2fdbf31a8f18407e100bb11ffb41ea709194bc033d96f5b94929

### December 26, 2026 · Public pathway eligibility and safety re-signing

Auth and Database Engineering own this [isolated proposal](../supabase/migrations/20261226221500_active_role_selection.sql) based on abd0b717. [Role selection](../components/role-os/RoleSelect.tsx) checks the underlying account role even when a public mode is present. At the profile lock, selection, community safety and completion require active status, an explicit non-admin flag, a known completion state and a recognized public pathway. Review null flags and missing pathways on legacy synthetic fixtures before integration. A requested role alone does not establish eligibility. The historical college, university and athlete-abroad-enrollment spellings resolve only inside onboarding. No new caller privileges or public endpoints are needed.

Changing the admin flag invalidates the previous safety decision, preserving the prior event. Returning to a public account requires a fresh review. This covers community safety only. It cannot establish guardian, school or full agreement authority. Keep the eligibility and invalidation checks when rolling application code back.

[Selection SQL](../tests/unit/role-os/selection-db.test.ts), [account UI](../tests/unit/role-os/selection-account.test.tsx), [signup](../tests/unit/role-os/selection-signup.test.tsx) and [completion](../tests/unit/onboarding/safety-choice-database.test.ts) use disposable PGlite tables, simulated identity and local transports. The old selector accepted an inactive profile and four ambiguous UI cases advanced. Separately a staff transition retained an accepted receipt. The combined corrected run passed 84 tests across four files, including checks over all 15 public pathways. No full migration replay, connected inbox, managed authentication, native browser, concurrency or device verdict. Review migration impact on the integrated revision before connected T04. No shared schema change.

Local log SHA-256 fingerprints

- Initial selection failures (5, 78 filtered) c3bf33bdb51439f9cd6ba0f2be9eca5de78052d2686eb402721fd5c32d9135b6
- Initial safety failure (1) 8268bfe14017e01a07b928e718b03d0ff1f78b26bdf8fbd7a9af4a5deab3a850
- Combined corrected run f227f05ac065f241421e7e3d0240352867bcde70b562e0e3d7c11d670e2d24de

### December 26, 2026 · Account transitions and old public audiences

Auth, Permissions and Database Engineering own this [isolated safeguard](../supabase/migrations/20261226222500_retire_feed_authority_on_account_change.sql). On 690f00d8 with the accepted T03 visibility function, a synthetic public binding stopped resolving during deactivation but resolved again after reactivation without a new decision. The proposed trigger retires only the affected owner's current decision on changes to activity, admin status, completion, role or mode. It leaves prior records intact. The resolver also checks public onboarding eligibility. Keep this guard during application rollback. No production issuer, backfill, publishing authorization or policy change. Existing historical decisions, simultaneous issuance and cached audiences need review before adoption.

Run `node scripts/qa/launch/isolated/onboarding-boundary.mjs /path/to/pinned-inputs` from the repository root. Supply [the exact T03 SQL file](https://github.com/sgwalton87/playbook-platform/blob/6ff3d8132620cd2cb6ff3183bd203fc83c3442ae/supabase/migrations/20261224235000_feed_binding_visibility_boundary.sql) by its original filename in that directory if missing from the checkout. The [exercise](../scripts/qa/launch/isolated/onboarding-boundary.mjs) checks all eight Git blob IDs before opening an in-memory PGlite database. It applies selected migrations in order with reduced tables, stubbed writer and session predicates and synthetic decisions. The corrected run verified activation without implied publication, hidden content, inactive denial, Record retirement, safety review on return, staff and pathway changes, and new permission without revival of older posts. This is a partial interaction test. The full migration chain, T05/T07 permissions, T13, browser and hosted gates remain open.

- Initial reactivation failure SHA-256 0d64a9b169b9ae9db8cf5e8e0360f2843011491a3297c08fcbb6c78091971071
- Corrected interaction SHA-256 4aade091cdc2f737b27036b5e68191f7e1b5d3bc40bdebc410106865b83b8228
