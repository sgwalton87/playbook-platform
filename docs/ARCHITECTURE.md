# Playbook OS Architecture

## Purpose
This document explains the Playbook OS platform architecture for engineers, reviewers, and AI coding agents working on production SaaS functionality.

## Network actions · December 14, 2026

The learner network dashboard links directly to existing workflows. The invitation manager at `/invitations?view=pending` lets senders review pending recipients, copy a reminder or open an email draft, and confirm withdrawal. Reminders point to the existing signed-in received invitations page. No automatic resend occurs.

The application workspace at `/application-workspaces?view=request` reuses ApplicationSupportRequestPanel and the existing PBOS application support endpoint. Only the final send submits a reviewed request. Unchanged retries in the same form reuse the request ID. The receipt requires a successful response with a saved request ID. See [data boundaries](DATABASE.md) and [mobile examples](UI_DESIGN_SYSTEM.md).

## Ownership
Owned by Playbook OS Engineering. Security-sensitive architecture changes require review from the platform owner and must be recorded in [DECISIONS.md](./DECISIONS.md).

## Last Updated
December 22, 2026

## Related Documents
- Constitution: [../CODEX.md](../CODEX.md)
- Agent rules: [../AGENTS.md](../AGENTS.md)
- Database: [DATABASE.md](./DATABASE.md)
- Design system: [UI_DESIGN_SYSTEM.md](./UI_DESIGN_SYSTEM.md)
- Roadmap: [ROADMAP.md](./ROADMAP.md)
- Release process: [RELEASE_PROCESS.md](./RELEASE_PROCESS.md)

## Platform Overview
Playbook OS is a Next.js App Router SaaS platform backed by Supabase and organized around the Scholar Record. The application presents role-aware dashboards and workflows for Scholars, families, educators, mentors, districts, universities, employers, admins, and partners.

### Interrupted achievement creation

A reviewed draft whose response was lost retains its request ID in memory through edits. Resubmitting identical reviewed fields reuses that ID. Changed fields require fresh confirmation with a different ID. Owner change, success, discard or leaving the form clears the retry context. No automatic writes occur.

## Architecture Philosophy
Playbook OS is not simply a web application; it is an Operating System for Scholars. The architecture must help Scholars build identity, prove achievement, receive support, discover opportunities, and continue growing over a lifetime.

Every architectural decision should support one or more platform pillars:

- Scholar Record
- Opportunity
- Community
- Verification
- Trust
- Lifelong Growth

The Scholar Record is the center of gravity for the platform. Domain engines create meaning from raw data, while pages and dashboards present that meaning to the right role at the right time. Engineering should therefore prioritize durable domain models, reusable engines, trustworthy permissions, and role-aware presentation over isolated page-level implementations.

## Scholar Record First Principle
Every feature must either:

- Improve the Scholar Record.
- Verify the Scholar Record.
- Interpret the Scholar Record.
- Present the Scholar Record.
- Unlock opportunities through the Scholar Record.

If a feature accomplishes none of these objectives, reconsider whether it belongs in Playbook OS. The Scholar Record is the platform's primary source of truth for achievement, evidence, relationships, readiness, and opportunity activation.

### Summary edit conflicts

After a conflict the editor fetches the latest saved summary and keeps the draft in memory only for the same owner and record. A new review, request ID and explicit confirmation are required. Deletions are never replayed automatically.

## Folder Structure
| Path | Responsibility |
| --- | --- |
| `app/` | App Router pages, layouts, route handlers, global styles, and route-level composition |
| `components/` | Reusable UI and feature components used by pages and workflows |
| `lib/` | Domain engines, clients, permissions, event bus, navigation, AI integrations, and business logic |
| `supabase/migrations/` | SQL migrations for schema, indexes, functions, and RLS policies |
| `docs/` | Engineering handbook, product records, architecture records, release history, and historical context |
| `tests/` | Test guidance and test-supporting documentation |

## App Router
Routes are implemented under `app/`. Page files compose feature experiences, layout files define shared shells, and route handlers under `app/api/` expose server-side API surfaces. Sensitive logic should remain in server contexts, while client components should focus on interaction and presentation.

### Record download

The Record page sends its current owner ID for a session consistency check. The authenticated server identity always determines the export scope. Only a complete six-section attachment produces a local download. A fallback link reuses the file until the page is hidden, the account changes or a fresh export starts.

## Authentication
Authentication is Supabase-backed. Client access should use public session-aware clients only for user-permitted operations. Server routes and server components are responsible for privileged decisions, identity verification, and writes that require trusted environment variables.

### Recovery link privacy · December 20, 2026

Playbook OS Engineering maintains the [recovery page](../app/reset-password/page.tsx). On mount it replaces the current history entry with the bare path before processing a recovery credential or presenting another CAPTCHA. The callback still requires the original PKCE verifier or a valid recovery token hash. Unsupported token fragments and ambiguous links cannot open the password form. Removing the URL parameters does not erase the original network request or control provider logs. [Disposable browser tests](../tests/acceptance/trusted-local-scholar.spec.ts) check the final address using boolean assertions to avoid recording links.


### Recovery across browsers

Email confirmation can succeed before the browser exchanges its one-time code. Only the browser that requested recovery holds the PKCE verifier. If exchange fails, explain how to start again on the intended device. Keep the password form closed, require a new security check and never resend automatically. A confirmed email alone does not prove a password update or back-office session.

Playbook OS Engineering · December 20, 2026 · [Release process](RELEASE_PROCESS.md) · [Recovery change](https://github.com/sgwalton87/playbook-platform/pull/521)


## Supabase
Supabase provides database, auth, and storage-adjacent capabilities. Schema changes live in `supabase/migrations/` and must be documented in [DATABASE.md](./DATABASE.md). Row Level Security protects user-owned, relationship-owned, and role-restricted records.

## Role System
Playbook OS models role-specific experiences rather than one generic account surface. Role logic is represented in `lib/role-os/`, `lib/permissions/`, `lib/navigation/`, and route-level dashboards. Supported role families include Scholar, family/guardian, educator, counselor, mentor, coach, district, university, employer, brand partner, and admin.

## Permissions
Permissions are relationship-aware. A user may access a Scholar's record only through ownership, invitation, institutional relationship, support relationship, or administrative authority. Permission logic should be centralized in domain modules and backed by database RLS whenever data crosses the Supabase boundary.

## Starting Five Architecture
The Starting Five is a core architectural subsystem for trusted Scholar support. It creates the relationship graph that powers:

- Invitations
- Permissions
- Collaboration
- Messaging
- Recommendations
- Support Networks

Relationship validation is enforced through both application logic and Supabase Row Level Security. This ensures that support roles can collaborate with Scholars without weakening privacy, ownership, or trust boundaries.

## Role-Based Operating Systems
Playbook OS provides independent operating systems built on one shared platform. Current operating systems include:

- Scholar OS
- Scholar-Athlete OS
- Parent / Guardian OS
- Teacher / Educator OS
- Counselor OS
- Mentor OS
- Coach OS
- College Recruiter OS
- College Admissions OS
- Employer OS
- Brand Partner OS
- Founder OS
- Athlete Abroad Hub
- Transition-Aged Youth OS
- District / School Administrator OS
- Community Partner OS
- Platform Administration OS

The executable registry declares exactly 17 unique OS identifiers and routes.
Operating systems may share platform components, but they do not share route
identity. Route presence is only implementation evidence; each OS still needs
role-specific workflows, permissions, durable data, recovery, and acceptance
evidence before certification.

## Role Dashboard Architecture
Dashboards are route-level experiences under `app/` that compose shared navigation, domain engines, and reusable components. Role dashboards should expose next actions, evidence status, opportunity status, messages, notifications, and trust/safety states relevant to that role.

## Shared Components
Reusable components live in `components/` and should follow [UI_DESIGN_SYSTEM.md](./UI_DESIGN_SYSTEM.md). Components should be accessible, responsive, token-driven, and free of hidden database side effects. Feature components may remain domain-specific until reuse justifies extraction.

## Domain Engine Architecture
Business logic belongs inside reusable domain engines rather than page components. Domain engines transform raw data into reusable business models consumed by dashboards, APIs, and user interfaces.

Major engines currently used or planned include:

- Scholar Record Engine
- Portfolio Engine
- Academic Intelligence Engine
- Opportunity Engine
- Event Engine
- Community Engine
- Learning Engine
- Compass AI
- Document Intelligence
- Gamification Engine
- Notification Engine
- Messaging Engine
- Trust Engine

Engines should expose stable interfaces, avoid route-specific assumptions, and keep platform rules testable outside of page rendering. Pages compose these engines; they should not become the permanent home for scoring, eligibility, recommendation, permission, or achievement logic.

## Gamification Architecture
Playbook OS uses gamification to reinforce authentic achievement rather than maximize engagement metrics. Reward systems include:

- XP
- Coins
- Badges
- Certificates
- Milestones
- Streaks
- Progress Tracking

Gamification should be connected to meaningful learning, verified progress, portfolio completion, community contribution, and opportunity readiness. Reward events should be traceable and resistant to abuse.

## Learning Architecture
The education platform supports:

- Courses
- Modules
- Assessments
- Reflections
- Certificates
- XP Rewards
- Coin Rewards

Meaningful course completion should update the Scholar Record automatically whenever appropriate. Learning workflows should connect instruction, reflection, evidence, completion, rewards, and portfolio growth rather than functioning as isolated content consumption.

## Opportunity Platform
Verified Scholar Record data powers recommendations for:

- Colleges
- Scholarships
- Employment
- Internships
- Mentorship
- NIL
- Athletics
- Study Abroad
- Events
- Brand Partnerships

Opportunity recommendations are generated through platform intelligence rather than static listings. The Opportunity Platform should consider readiness, evidence, role context, goals, relationships, and trust signals before surfacing actions.

## Trust Layer
The Trust Layer evaluates the quality and reliability of the Scholar Record using signals such as:

- Activity
- Evidence
- Verification
- Achievement
- Outcomes
- Community

Trust powers recommendations, opportunity readiness, verification workflows, moderation decisions, and future AI capabilities. Trust signals should be explainable enough for Scholars and support roles to understand what improves readiness.

## Playbook Event Bus
Domain engines communicate through an event-driven architecture rather than direct coupling. Example event flow:

Achievement Created

↓

Scholar Record Updated

↓

Trust Engine

↓

Portfolio Engine

↓

Opportunity Engine

↓

Notifications

↓

Compass AI

↓

Role Dashboards

The Event Bus enables scalable platform evolution while minimizing coupling between systems. New events should define actor, subject, payload, permissions, lifecycle, and downstream consumers.

## Data Flow
1. Users authenticate through Supabase.
2. Routes load permitted records through server-aware clients or route handlers.
3. Domain engines in `lib/` transform database rows into product-ready models.
4. UI components render role-specific experiences and actions.
5. User actions call route handlers or server-safe functions.
6. Writes update Supabase, emit events, and refresh downstream views.
7. Intelligence engines may consume Scholar Record data and produce reviewed recommendations.

## API Strategy
API route handlers in `app/api/` own server-side integrations, trusted writes, and workflows that must not expose secrets to browsers. API responses should use predictable status codes and stable JSON shapes. New APIs must document data ownership, permissions, validation, errors, and test coverage.

### Invitation controls on narrow screens · December 26, 2026

Community Engineering · [Sender](../components/invitations/InvitationCenter.tsx) · [Local tests](../tests/unit/invitations/sender.test.tsx)

The form shows the full selected role in text associated with its selector. The grid can shrink, names can wrap and controls and links request at least 44 CSS pixels in height. On a13e4b66 both new assertions failed (11 excluded). Final sender file passed 13/13 including 11 earlier checks. These inspect declared styles in a simulated DOM. Types and diff passed. Lint retained one existing image warning.

[Offline browser check](../scripts/qa/launch/isolated/invitation-sender-mobile.mjs) · HOLD at 0/4 widths. The first harness had a syntax error. After correction the Chromium launcher had no executable. The separate browser could not reach loopback. The final script passed syntax checking only. Run `node scripts/qa/launch/isolated/invitation-sender-mobile.mjs` with local Playwright Chromium or a trusted local Chromium binary selected via CHROMIUM_PATH. Verify 320, 390, 430 and 1280 CSS pixels. Uses synthetic intercepted responses, a plain link substitute and no Next server. Check real devices separately.

## Account access before routing · December 26, 2026

Identity Engineering owns [password sign-in](../app/login/page.tsx), [callback](../app/auth/callback/page.tsx) and [role resolution](../lib/roles/registry.ts). Existing public profiles require an active account, matching owner and registered role. Metadata is only for a missing profile. An operator role cannot enter through a public profile mode. Active admin routing keeps the explicit grant requirement. Strict role checks reject inherited keys and non-string values. The legacy display helper retains its documented default.

On a new exchange, check the current session before initialization and again before navigation. Cleanup on a failed profile check is local and limited to the matching exchange. The client cannot undo a submitted write. Never infer permission from a destination.

On 13762783, 21 targeted tests failed with 64 excluded. A broader run passed 185/186. Its source assertion depended on indentation. The updated [contract test](../tests/unit/onboarding/profile-authority-hardening.test.ts) checks the governed RPC and desired role argument. The prior inactive Family routing expectation was replaced by explicit denial. Final 189/189 in 10 files including [session changes](../tests/unit/auth/session-signin.test.tsx), [login](../tests/unit/auth/login.test.ts) and [canonical roles](../tests/unit/onboarding/role-registry.test.ts). Types and diff passed with one existing lint warning. Simulated auth and destinations only. Real redirects, the locked build, hosted permissions and review remain open.

Local SHA-256 logs · initial `eb82c6256bc8c7dc3b54d583f027c77c9ebb58de990f0687dc247e0b3156b81f` · intermediate `125ed6f4e497bac26c915c8803f3e9fffce3e60eeb82d47e28a472abb1f4c46c` · final `b3174f2572baa6f5effd49f3da140e3b55508670c85de2681281ff2897efb792`.

## Sender invitation recovery · December 26, 2026

Community Engineering owns [the sender view](../components/invitations/InvitationCenter.tsx), [history](../app/api/invitations/manage/route.ts) and [creation](../app/api/invitations/send/route.ts). History and creation require an explicitly active Scholar Record role and exclude platform operators. Private responses disable caching. History removes codes outside pending status. Withdrawal continues through the signed-in owner RPC. A missing or negative RPC decision cannot confirm withdrawal.

The form serializes actions and hides old private details as soon as a write begins. A creation link requires a matching receipt, same-origin invitation path and matching pending entry on readback. A confirmed withdrawal cannot reappear as pending during this visit. If an outcome is unclear, Check invitations reads status without sending or withdrawing again. Existing copies of a link outside this screen and other open sessions still require server enforcement.

[Sender simulations](../tests/unit/invitations/sender.test.tsx) and [endpoint cases](../tests/unit/invitations/pending-api.test.ts) with [role checks](../tests/unit/invitations/invitations.test.tsx) · Baseline e94410bf failed 15 of 28. First fix passed 28 but failed initialization lint. Final local subset passed 35 of 35 including seven more cases. Types and diff passed, lint has one existing profile image warning. No mail or live database. Browser, locked build, hosted authorization, database enforcement and release remain unverified.

Local log SHA-256 · initial `18f204ca1c2c8baf573f378bbaee8553640a390171f396ffad0bd1648837a485` · final `4f8888fdb8412964c08ce83abc23614ed26e6467fea683f39b46e7d2c42e0637`.

## Returning to an invitation · December 26, 2026

Identity and Community Engineering own this [handoff](../lib/invite-auth/inviteAuth.ts). The review page no longer copies the token into new login URLs or local storage. A fixed `invite=inbox` hint carries the intent through password login, Google, signup, verification and resend. A single old 64-character hexadecimal locator is converted to that hint. Duplicate or unrecognized inputs have no effect. The marker conveys neither a decision nor permission.

Active, onboarded public users reach the signed-in recipient inbox. Incomplete profiles continue through Start Here. A relationship or authority hold remains visible with an option to review invitations after a confirmed setup response. Unconfirmed saves cannot advance. Admin routing stays separate. The user chooses a pending invitation and decides again. The inbox rechecks its recipient, so switching accounts does not transfer the invitation.

[Sign-in and callback cases](../tests/unit/auth/session-signin.test.tsx) · [Verification and resend](../tests/unit/auth/verification-handoff.test.tsx) · [Setup](../tests/unit/onboarding/start-safety-recovery.test.tsx) · [Review](../tests/unit/invitations/decision.test.tsx)

On d245c85a, nine targeted checks failed. The updated local run passed 261/261 across 14 files. Tests simulated identity and router calls. The DOM environment cannot navigate between documents. Confirm provider redirect allowlists, message templates, real browser navigation and device behavior in the approved isolated environment before connected credit. No mail was sent.

- Initial log SHA-256 `b880bfc6233d648263ad2f9a73f094816fb86d7ae79aa419f2e68952f4342024`
- Combined log SHA-256 `45e06ccbaee7db474cdca54b58f7fd5263d86c8f2578e4c8be529aa66a3f9547`

### Support invitation review · December 26, 2026

Community Engineering owns the [recipient inbox](../app/invitations/received/page.tsx) and [decision page](../app/invite/%5Btoken%5D/page.tsx). Both use signed-in handlers under [invitations](../app/api/invitations). No service-role lookup or live delivery is needed.

- GET received uses a nonnegative offset and 30 pending rows ordered by creation time and ID, with one extra row for pagination. Directory invitations require the exact signed-in account ID. Only email-addressed rows can use the exact email match. The active profile determines the return link. POST code looks up a single pending email invitation. Both lookups require an active public role and return private, non-cacheable responses. Finding a code grants no access.
- POST accept requires an explicit accepted or declined decision. Missing decisions return 400. The recipient binding and pending status are checked before either action. Acceptance also checks the current role, activity and canonical destination. The existing database claim remains authoritative for concurrency, permissions and verification. A mismatched result returns an error even if the transaction already committed.
- The client checks token, decision, relationship, activation state and destination before routing an acceptance. Mentor validation requires a request ID. A relationship-only result does not authorize record access. A timed-out decision is never automatically retried. The inbox shows pending items only. Absence does not prove the outcome.
- Historical links with a stale destination must be reconciled before acceptance. Paging is a live view, so concurrent changes can shift page boundaries. The hosted database, role policies, legacy links, expiry, concurrent claims and device layouts still require separate proof.

Run `npm test -- tests/unit/invitations/inbox.test.tsx tests/unit/invitations/decision.test.tsx tests/unit/invitations/received-invitation-recovery.test.ts --maxWorkers=1` with synthetic settings. On parent 5ec6306d, 25 inbox and 20 decision cases failed. Three additional preflight cases failed before the final correction. The combined run passed 55/55 with simulated auth, router and database responses. It did not run hosted SQL or send email.

| Isolated log | SHA-256 |
| --- | --- |
| Inbox before | `d86c20a1c3fbb08014e69600328f4bfa4cd8c52ef0440b76dd306ea82d121771` |
| Decision before | `821404cf32a3a9973bd063b6a1a7dac4428917197ee96140c672cbd84fa386b1` |
| Additional preflight cases | `64865d2fe18a951b897e44381540b6f3281d7ea4d9214dc4788a53319f6e7636` |
| Combined | `6c0a01cefcf137b11f87b92a8828fc91010751ba675798326c1b0f2cb7b3061c` |

The [explicit decision follow-up](DATABASE.md#explicit-invitation-decisions--december-26-2026) supersedes the initial run. Three additional directory cases failed on 720a0e4e, and the original SQL accepted an omitted decision. The updated suite passed 59/59 including disposable PostgreSQL. To reproduce, add `tests/unit/invitations/explicit-decision-db.test.ts` to the command above. PostgREST query parsing, hosted RLS and concurrency remain untested.

| Additional isolated log | SHA-256 |
| --- | --- |
| Directory failures | `119d0c4dcb6a2f879f0980fa4e0e83d7725097cde2456e7686d14ea2a868eb14` |
| Original SQL | `daa0a3f088b166cdc7b79f073f07cb2f29fc02faeabbe4b8977532293dafcdab` |
| Final four files | `bd584cfbd3b4565d448a43f66a7a14aaa39aabd8e16b783ad6fe6278c9a69abd` |

### Transcript PDF · December 22, 2026

Playbook OS Engineering maintains [the transcript download](../app/api/record/transcript/route.ts). The Save or print menu submits a native POST with a matching owner and an inline or attachment mode. The server uses the authenticated learner's ID for all reads and checks onboarding and role before reading and again before responding. It streams no raw evidence to the browser. PDF and text responses are private and uncached. Invalid mode returns 400, missing session 401, mismatched owner or role 403 and failed reads or rendering 503. [Route tests](../tests/unit/application-workspace/transcript-pdf.test.ts) exercise the renderer with isolated data.

### Digital Scholar Record™ · December 22, 2026

Playbook OS Engineering maintains [owner exports](../app/api/record/export/route.ts). GET remains private JSON. POST accepts a matching owner and inline or attachment mode only, reuses the same paginated sources and checks learner authority after rendering. The [unofficial PDF](../lib/scholar/digitalRecordPdf.tsx) includes a watermark, page totals and closing rule. The scholar reviews the file and chooses the recipient in their own device’s share sheet. Copies leave Playbook’s control. No external email is sent by this endpoint. [Portability tests](../tests/unit/application-workspace/portable-record.test.ts) cover denial of seal requests and account changes.

Official issuance remains unavailable. The required flow is:

1. Ask the supervising third party by email to review only the selected activity or accomplishment. Require an independently authorized supervisor, a verified email, consent and a single-use expiring invitation. Email delivery alone cannot validate a claim.
2. Record the supervisor’s decision against the exact item revision, dates, hours and evidence. Exclude self-approval, stale, declined, expired, edited and revoked items. Show a check only while that decision remains current.
3. Have the system recheck all selected items, sign off on a fixed snapshot and issue only verified items. Apply the official seal, record-specific watermark, numbered pages and final closing rule. Sign the finished file and let an authorized recipient check the original and its current withdrawal status. A visual mark alone cannot authenticate a copy.

### Verification response privacy · December 20, 2026

Playbook OS Engineering maintains [the verification API](../app/api/admin/verification/route.ts) for the authenticated reviewer queue and decisions. GET and PATCH use the caller’s session and existing review functions. The route sets private, no-store and nosniff on JSON results, including denials. It returns controlled messages for database errors and rejects malformed JSON before calling the review function. Brand Partner decisions still require the dedicated communication workflow. [Response tests](../tests/unit/verification-review/response-privacy.test.ts) cover both methods with isolated session and database substitutes.

## Scholarship Finder private evidence

Playbook OS Engineering owns the read-only Scholarship Finder evidence view. The public Opportunity Marketplace continues to serve listings. The separately linked `/scholarships/evidence` view uses `GET /api/scholarships/evidence` with the current account ID in `x-record-owner` to detect mismatched or stale requests. Supabase authentication determines the owner. The route accepts no query parameters and requires a durable onboarded learner. It rechecks session and learner authority before returning an owner-scoped response with `Cache-Control: private, no-store`.

The response contains the reported grade level and GPA, canonical learning credential names, badge names, and leadership and service activity names. Unknown academic values are null. A duplicate credential ID contributes once. Distinct IDs with identical names remain distinct. No identifiers, evidence payloads, contact values, reflections or source records are returned. Review is confined to the signed-in learner and causes no catalog personalization, recommendation, eligibility decision, application submission or sharing.

The route returns 400 for unsupported query parameters, 401 for no signed-in account, 403 for a mismatched owner or unavailable learner authority, and 503 when an evidence source fails. Unit tests cover shape, missing grades, duplicate IDs, constrained queries and owner denial. See [Scholarship Finder](../app/scholarships/README.md) and [database authority](DATABASE.md).

## Brand Partner registration-save API — November 18, 2026

**Purpose:** Persist complete applicant-supplied business-formation and safeguarding declarations without resubmitting or changing an already-pending Brand Partner verification decision. **Owner:** Playbook OS Engineering. Related: [Brand verification authority](GOVERNANCE/DECISIONS/BRAND_PARTNER_VERIFICATION_AUTHORITY.md), [database governance](DATABASE.md), [release process](RELEASE_PROCESS.md), `app/api/brand-verification/route.ts`, `components/brand/BrandPartnerVerificationGate.tsx`.

- `GET /api/brand-verification` returns the signed-in Brand Partner's verification request, separate `registrationDetails` (which may be `null` even when a pending request exists), and reviewer-safe public workflow message. Its response is `Cache-Control: no-store, private`.
- `PATCH /api/brand-verification` receives `{ registration: { formationState, entityType, entityNumber, safetyAnswers, safeguardingAccepted } }` and returns `{ ok: true, savedAt, message }` only after successful owner-scoped UPSERT into `brand_partner_registration_details`. There is **no** change to `brand_partner_verification_requests`, submission time, campaign/compliance approvals, archived evidence, or reviewer communications. This is a **save**, not a new verification submission, and not an approval.
- **Ownership and authorization:** The authenticated Supabase user must have an existing profile with canonical role `brand-partner` and completed onboarding. The database RLS additionally limits insert/update to `brand_user_id = auth.uid()`; approved requests are immutable through this route. The server uses the signed-in user's ID, never a request-supplied owner ID or service-role key.
- **Validation:** `parseRegistration` requires recognized jurisdiction, supported entity type, entity-number length limit (public entity number only; never SSN/EIN), answers to all five safeguarding questions, and explicit safeguarding acknowledgement. A malformed request returns HTTP 422; signed-out HTTP 401, wrong role HTTP 403, incomplete onboarding or approved verification HTTP 409, missing profile HTTP 404, and a storage/permission failure is reported as an error rather than a successful save.
- **Client write ordering:** `BrandPartnerVerificationGate` prevents an independent save and the full verification `POST` from running concurrently; declarations and both submit controls are disabled while either mutation runs. The `POST` retains existing consent, evidence and contact validations and is the only action that starts/resubmits review. On reload, the applicant's registration is restored from `registrationDetails` when it exists, and a warning plus save action appears when it does not. Already-uploaded private business evidence is displayed from separate private object metadata; native file inputs intentionally remain empty after page navigation.
- **Test coverage:** `tests/unit/brand/brand-registration-persistence.test.ts` asserts valid signed-in save, owner-scoped UPSERT, pending status preservation, required declarations and error behavior. `tests/unit/brand/brand-registration-return-login.test.tsx` verifies the pending/empty state, an independent save, re-mount/return hydration, retained evidence listing, and serialized save/submit interactions. The existing admin document and verification authority tests remain required.
- **Release controls:** No production account data is edited by these tests, no migration is required, and a Vercel preview is not a completed live-account acceptance. Approval requires normal CI, security-governed release, production deployment, and a same-account sign-out/sign-in persistence check with preserved documents and unchanged pending status.

## State Management
Prefer server-rendered data and local React state for route-level interactions. Use domain engines for computed state and avoid introducing global state unless multiple independent routes require the same client-side source of truth. Persist durable state in Supabase rather than browser-only stores.

## Deployment
Deployments should follow [RELEASE_PROCESS.md](./RELEASE_PROCESS.md). Production deployment requires passing build, lint, migration review, environment variable verification, observability readiness, and rollback planning.

## Architecture Change Control
Material architecture decisions must be recorded in [DECISIONS.md](./DECISIONS.md). Examples include changing auth providers, introducing new global state, adding third-party data processors, changing role boundaries, or adopting a new deployment architecture.

## Achievement event failure boundary — October 20, 2026

Owner: Playbook OS Engineering. Related: `lib/events/bus.ts`, `lib/playbook-record/services/achievements.ts`, database handbook.

The synchronous event bus awaits derived writers and propagates their database failures. A failed canonical achievement read must not generate a zero-score Trust report. Repository inserts for Trust, Timeline, Portfolio, Opportunity and Compass now reject failed persistence rather than return an ignored error object. This does not roll back earlier browser/API writes and does not authorize automatic event replay. The staged atomic SQL command and durable, idempotent downstream delivery must replace the sequential form path before the whole achievement journey is certified.

## Admin verification documents and email directory — October 28, 2026

Owner: Playbook OS Engineering. Purpose: connect durable private evidence and operational mailbox purposes to the existing Founder/Admin surfaces.

`/admin#brand-verification-documents` is the retained Brand Partner document folder, with Active and Archived views, archive reasons, and authenticated file opens. `/api/admin/verification/brand-evidence` lists metadata through the guarded database library; `/file?documentId=…` rechecks admin authority on every open and streams the authenticated Storage download. Dashboard links have no timed bearer token. `/archive` records archival metadata without deleting the file. Public profiles and notification emails do not contain document contents or access tokens.

The Founder Command Center at `/founder` renders the ten-address purpose registry in `lib/email/directory.ts`. `lib/email/emailConfig.ts` provides sender configuration for the same mailbox keys, with explicit environment overrides. The Brand Partner review folder identifies `onboarding@playbookseriesinc.org` as its operational inbox and displays a 72-hour target from the current submission. The directory does not provision provider mailboxes, forward mail, grant account roles, or claim notification delivery. Existing SMTP sending is unchanged; no email is sent by this change.

Related: [Database retention](DATABASE.md#retained-brand-partner-document-folder--october-28-2026), [Brand Partner authority](GOVERNANCE/DECISIONS/BRAND_PARTNER_VERIFICATION_AUTHORITY.md).

## Brand Partner human review and return invitation — October 28, 2026

`lib/verification/templates.ts` is the shared preview/server notification catalog: approval, review started, ten additional-information reasons and six decline reasons. `/api/admin/verification/brand-review` validates decisions, saves through the atomic database command and dispatches the committed communication. `/communications` exposes safe admin log projections and retries only eligible unsent records. Private notes remain separate from applicant messages and email. The existing Brand Partner authority flags activate its allowed workspace; no unrelated roles or student-data access are granted.

`/api/admin/verification/registry` derives public lookup inputs from the authorized request, uses California's documented official API when keyed, and otherwise offers bounded official-domain AI research through Vercel AI Gateway. Returned research is advisory and cannot mutate approvals. Applicant safeguarding answers and private notes never enter the AI prompt. Details are in the [verification release](releases/2026-10-28_BRAND_VERIFICATION_RELEASE.md).

## New password screening

Playbook OS Engineering · December 19, 2026 · [Release process](RELEASE_PROCESS.md)

Signup and password reset check new passwords only on submission. The browser sends the first five hexadecimal characters of a SHA-1 digest to the [Pwned Passwords range service](https://haveibeenpwned.com/API/v3#PwnedPasswords) with padding requested, no credentials and no referrer. The service can see the client IP and prefix. The browser compares suffixes locally. A match, timeout or unusable result stops the submission. Existing sign-in remains available. Isolated tests simulate range responses.

This control covers the Playbook forms only. Before launch, require provider enforcement or demonstrate equivalent server enforcement for every password write, including direct Auth requests. Verify production availability, privacy disclosures and recovery on the release revision.

## Authentication page privacy and session checks

Playbook OS Engineering · December 19, 2026 · [Release process](RELEASE_PROCESS.md)

Login, check-email, callback and reset responses suppress the Referer header on outgoing requests, reject framing and disable MIME sniffing. This limits disclosure of query parameters to subresources. It does not remove incoming request URLs from infrastructure logs. Verify these headers on the deployed revision. The disposable Scholar journey exercises the inactivity warning, keyboard focus, extension, expiration and denial of a subsequent dashboard visit using the browser clock. It makes no claim about provider-wide session revocation.

### Back office · Dec 20, 2026
Playbook Engineering owns /admin. Its operator-only layout replaces the overlapping product navigation on admin pages. Overview, people, verification, schools, universities, partners, learning, events, opportunities, communications, cases, reporting, security and PBOS share a searchable directory. Existing review APIs and publication controls stay authoritative at /admin/verification. Support work is separate from scholar messages. Reports export only summary values. Workshop accounts require the server flag. A missing data service shows an error and leaves the directory usable. See [migration notes](DATABASE.md) and [release checklist](MASTER_CHECKLIST.md).

Studio preserves all 42 tools in five searchable groups with a return link to the back office. Dashboard search includes the same tool list. The reports section replaces the former analytics destination, which had no page. Module completions measure activity separately from enrollment. Only databases with the existing enrollment source report that count. Verification totals require reviewer authority.

The Beta 3.1 entry opens the historical checklist at /studio#beta-31. It carries no current release or mission verdict.

### DSR seal review intake and media links · December 22, 2026

Playbook OS Engineering routes [DSR requests](../supabase/migrations/20261222092500_dsr_review_intake.sql) to Back Office → Support. Only the active, onboarded learner can check or request their own case. The request includes a profile reference, no files or contact details. An open case is reused. Closing a support case never issues a seal. The email draft fallback requires the user to send it and does not confirm receipt.

[Media kit repair](../supabase/migrations/20261222092000_media_kit_random_source.sql) qualifies the existing random generator in the installed pgcrypto schema while preserving the empty search path and packet allowlist. Rehearse both migrations with the [isolated database test](../tests/unit/application-workspace/dsr-review.test.mjs). Review before applying to shared infrastructure. Rolling back the UI leaves the additive intake and existing case history intact.

## Digital Scholar Record™ verification and issuance

Playbook OS Engineering owns the record workflow. See the [decision log](./DECISIONS.md) and [issuance migration](../supabase/migrations/20261222100000_dsr_issuance.sql).

At /record a learner pairs one entry with an active, connected coach, educator or counselor. The approved institution, confirmed account email, role and name must match. This match has a one-year maximum lifetime. A community supervisor requires an independently vetted entry-specific private.dsr_authority assignment. Support intake cannot grant a seal. The learner explicitly consents to sharing the displayed entry before email. No private evidence attachments, reflections or other entries go in the invitation.

POST /api/record/seal uses server authentication, a fixed HTTPS origin and a service-only exchange. The invitation fragment opens /record/verify. Only the assigned verified account can review and explicitly submit a typed signature within 48 hours. Reopening an invitation cannot record another decision. A correction requires another request. Editing an entry invalidates prior proof. Use revoked_at on the authority or individual registry row for withdrawals.

The learner reviews the verified set and submits a native form for an inline PDF. The API rereads the set around rendering and checks the stored receipt before returning bytes. GET /api/record/seal?id=… checks live proofs and a detached Ed25519 signature. It returns no entry details. Select the PDF there to compare its bytes locally. A QR or watermark alone cannot authenticate a copy.

### Release and rollback

Keep DSR_ENABLED unset until independent review, disposable migration rehearsal and isolated mail testing. Vercel previews sharing production data reject the flow. The migration needs existing profiles, student_activities, achievements, playbook_records, support and school verification tables. Check trigger permissions and review private schema grants before rollout. Set server-only DSR_ORIGIN to the canonical HTTPS origin without a trailing slash, DSR_SIGNING_PRIVATE_KEY and DSR_SIGNING_PUBLIC_KEY to a matching PEM pair in managed secrets. Use the existing Supabase service credential and SMTP configuration. Never put keys in a client bundle or repository. Test with separate learner and supervisor sessions, scan a printed QR and verify original and changed copies before release. No production data backfill.

Disable DSR_ENABLED and restore the previous app to stop issuance. Keep private decisions and receipts. Verification is also unavailable while disabled. Replacing the only trusted key invalidates older receipts, so plan key retention before rotation.

### Learner screen access · December 14, 2026

Playbook Engineering · [Session guard](../components/auth/SessionGuard.tsx) · [Learner authority](../lib/auth/learner-authority.ts)

My Record and Transcript check the verified user's current profile role and onboarding before mounting any learner forms. A partner sees a link to the correct dashboard and issuer assignments. Assignment visibility and decisions continue to require their own server-side checks. The screen check does not replace API authorization or database row policies.

### Private support responses

The support inbox and application support endpoints send private, no-store JSON on success and failure. Clients receive fixed error messages without database or server configuration details.

### Money Lab workshop · December 15, 2026
Learning Engineering owns this optional College Application Playbook activity. See [release instructions](releases/money-lab.md). The page, allowlisted media and private API require a published course and server-verified access on every request. Only the founder or admin role can create a session. Learners must have completed onboarding. An RSVP does not establish workshop authority. A private 12-character code authorizes eligible learners for one room during its first 15 minutes. The API derives the seat from the signed-in account. GET uses X-Workshop for a membership-checked view. Same-origin JSON POST handles creation, enrollment and game commands. The student content module omits quiz solutions. Only a graded tile returns its answer. The host chooses the activity for the room. No rewards, grades or external reporting. Enrollment is specific to this activity. The ungraded practice client includes the lesson key.

### Workshop finance routes

The admin register and the private invitation use same-origin JSON POST requests to `/api/workshop-finance`. Staff identity comes from the server session. The one-use invitation travels in the URL fragment and is verified server-side. The separate `/api/workshop-reconcile` POST accepts only a scheduler bearer credential and selects an existing invoice in the database. It accepts no invoice fields. Responses use private, no-store caching. See the [workshop release procedure](releases/workshop-finance.md).

## New password screening

Playbook OS Engineering · December 19, 2026 · [Release process](RELEASE_PROCESS.md)

Signup and password reset check new passwords only on submission. The browser sends the first five hexadecimal characters of a SHA-1 digest to the [Pwned Passwords range service](https://haveibeenpwned.com/API/v3#PwnedPasswords) with padding requested, no credentials and no referrer. The service can see the client IP and prefix. The browser compares suffixes locally. A match, timeout or unusable result stops the submission. Existing sign-in remains available. Isolated tests simulate range responses.

This control covers the Playbook forms only. Before launch, require provider enforcement or demonstrate equivalent server enforcement for every password write, including direct Auth requests. Verify production availability, privacy disclosures and recovery on the release revision.

## Authentication page privacy and session checks

Playbook OS Engineering · December 19, 2026 · [Release process](RELEASE_PROCESS.md)

Login, check-email, callback and reset responses suppress the Referer header on outgoing requests, reject framing and disable MIME sniffing. This limits disclosure of query parameters to subresources. It does not remove incoming request URLs from infrastructure logs. Verify these headers on the deployed revision. The disposable Scholar journey exercises the inactivity warning, keyboard focus, extension, expiration and denial of a subsequent dashboard visit using the browser clock. It makes no claim about provider-wide session revocation.

## Back office sign-in

Playbook OS Engineering · December 20, 2026 · [Release process](RELEASE_PROCESS.md)

The password and verified callback paths route an active stored admin profile with the administrator flag to /admin. Public registration and user metadata cannot select this destination. Routing creates no grants. The platform operator checks and database reviewer policies still govern access. District administration remains separate.

### Back office · Dec 20, 2026
Playbook Engineering owns /admin. Its operator-only layout replaces the overlapping product navigation on admin pages. Overview, people, verification, schools, universities, partners, learning, events, opportunities, communications, cases, reporting, security and PBOS share a searchable directory. Existing review APIs and publication controls stay authoritative at /admin/verification. Support work is separate from scholar messages. Reports export only summary values. Workshop accounts require the server flag. A missing data service shows an error and leaves the directory usable. See [migration notes](DATABASE.md) and [release checklist](MASTER_CHECKLIST.md).

Studio preserves all 42 tools in five searchable groups with a return link to the back office. Dashboard search includes the same tool list. The reports section replaces the former analytics destination, which had no page. Module completions measure activity separately from enrollment. Only databases with the existing enrollment source report that count. Verification totals require reviewer authority.

The Beta 3.1 entry opens the historical checklist at /studio#beta-31. It carries no current release or mission verdict.

## M16 • Résumé evidence on the DSR release branch

The private résumé selector calls GET /api/record/export with x-record-purpose set to resume and the signed-in owner's ID. It reads only achievement IDs, titles and dates plus current course receipts. The preview rechecks source identity, full timestamp, verification, outcome and issuer. Session storage retains selected keys and order only. Prior copies remain outside revocation control. See [credential visibility](./ENGINEERING/CREDENTIAL_VISIBILITY.md).

## Community safety during onboarding

2026-12-24 · Playbook Engineering and Consent · QA only, release review pending

Start Here now reads the current community safety decision from the signed-in user's server history. Saving a draft never accepts terms. A user can accept the displayed version, or decline and pause setup. A changed account, role or tracked profile context requires a new check.

Both the role endpoint and the scholar compatibility endpoint require `X-Playbook-Safety-Receipt` for completion. Callers must pass the current acceptance returned by `onboarding_safety_choice`. A missing or stale decision returns 409 before activation. The UUID alone cannot authorize another account. Database completion checks the latest decision under the profile lock. A pending connector response still means pending.

See [the client contract](../lib/onboarding/safetyChoice.ts) and [the data model](DATABASE.md#community-safety-during-onboarding).

## Applicant verification status · December 26, 2026

Identity Engineering maintains [the pending page](../app/pending/page.tsx). A signed-in owner can recheck verification and retry a failed read. Approval uses the [active public pathway and onboarding rules](../lib/auth/login.ts). A requested role alone never establishes access. Private account details are removed on sign-out or identity replacement. Both pending and denied applicants can contact the verification inbox or sign out. Navigation grants no permissions.

QA parent 9d986498 passed 15 canonical destinations and failed 14 additional [simulated checks](../tests/unit/auth/pending-page.test.tsx). After the change 29/29 passed, as did changed-file lint, isolated TypeScript and diff checks. The locked build, browser, hosted authorization, T04 and T05 remain open. No mail was sent.

Local SHA-256 logs · initial `99dd36ec0155833f5dc4ede7b78c140fe4bd2f0a4cf47a58748a06ed7fbadd55` · final `57dc471c80f0b79c681a3b71549166815699f8e81a0f7307159768afb373a808`.

## Compass and Record identity · December 26, 2026

Guidance Engineering owns the [Compass panel](../app/compass/page.tsx). The [layout](../app/compass/layout.tsx) passes the checked Record owner to the academic panel. The panel checks that identity before and after reading A–G progress. Permission loss hides both panels. A temporary read failure hides the actions and offers Refresh Record. [Progress interpretation](../lib/compass/progress.ts) uses reported years and category requirements. Missing years are excluded, measured zero is retained and a current class is never assumed to be completed. The panel discloses the source and leaves grades and earned credits unknown. Recommendations remain provisional.

On 3e24dc62 the first five [panel tests](../tests/unit/compass/academic-panel.test.tsx) had four failures. Final 13/13 simulated and engine checks passed across the panel, Record refresh and Compass core. Changed-file lint, isolated TypeScript and diff checks passed. The standalone browser fixture now supplies the checked owner. It was not run because Chromium is missing. No hosted, connected, locked build or acceptance claim.

Local SHA-256 logs · initial `4be8395abaef010841378ae04e1b73d047c9dc4f31e41b34f96307f4f3a98a33` · final `708dce0d544e144e0bfbae25910c0b022f5d993617e5c1b80557a09c67f8d480`.

## Record summary access · December 26, 2026

Records Engineering owns the [summary API](../app/api/record/summary/route.ts). It requests an active owner check from [learner authority](../lib/auth/learner-authority.ts) before reading or submitting a correction. The persisted profile must match the signed-in owner. A platform operator cannot use a learner mode. Recheck the same learner pathway before returning the summary. The database remains responsible for authorization at commit time.

On ba950da4 nine [API checks](../tests/unit/application-workspace/record-summary-api.test.ts) failed and five passed. The intermediate implementation passed the tests but TypeScript rejected a conditional select string. Separate typed selectors passed 14/14 with simulated authentication and database responses, changed-file lint, isolated types and diff checks. No live correction, hosted validation or gate credit.

Local SHA-256 logs · initial `951bc1d076ded02d08d5dab4d03d6bd186e7e4f80c1b8151a341516690e15902` · type failure `ae80d5b06abc920d0b9d7a6be8296ccd8be601758df0c41ce3bc15ff63b38254` · final `52204573bdb7d0d96cc44df9f114e8b8e327c5ce1fa50fd9fcd6b1b531268316`.

## Achievement and evidence access · December 26, 2026

Records Engineering applies the active owner check to [creation](../app/api/record/achievement-command/route.ts), [listing and revision](../app/api/record/achievements/route.ts) and [evidence](../app/api/record/evidence/route.ts). A changed learner pathway or lost access during a read withholds the response. Corrections and creation still require explicit confirmation. Hosted grants and enforcement during an in-flight write remain separate database checks.

On b3fc20a8 the four valid owner cases passed, while 20 [denial and access-change cases](../tests/unit/application-workspace/record-owner-access.test.ts) failed. The final five-file suite passed 31/31 including two disposable PGlite cases for consent, row policies, revisions and replay. Profile reads at the API boundary were simulated. Changed-file lint, isolated TypeScript and diff checks passed. The Compass browser fixture was updated but not executed. No shared changes, production activity or connected gate credit.

Local SHA-256 logs · initial `890164c6f3ec02e2f61c6f7dd30f456d88db01dde04010f1bbeee7fd837cb2c6` · final `3d5c00a6bc0bdce747fb20ff308167c1a2fa5dbbe04c583bb926db8da206acb3`.

## Compass evidence withdrawal · December 26, 2026

Guidance and Records Engineering maintain the [list](../components/compass/CompassEvidence.tsx) and [evidence control](../components/playbook-record/CurrentEvidence.tsx). A current 401 or 403 response hides the Compass summary, course panel, achievements and actions together. The user must refresh the Record to check access again. Temporary evidence errors permit a manual retry. Aborted requests cannot close a newer session.

On 0b355a73, two of three [screen-to-handler checks](../tests/unit/compass/record-session.test.tsx) failed. All three passed after the fix, plus three existing evidence regressions. The tests use the actual layout, panel and API handlers with simulated auth, data and transport in jsdom. Changed-file lint, isolated TypeScript and diff passed. No browser, hosted or connected gate claim.

Local SHA-256 logs · initial `666efa40207e8ae3635cdcc864f1c171821b15d383429b2e688760c8a23afc87` · final `4836951bd380dde6e41107152b38958fc3cdc2217d64c78135a7d5bee25a2506`.

## Record delivery permissions · December 26, 2026

Records Engineering owns the [export and résumé](../app/api/record/export/route.ts), [learning copy](../app/api/record/learning/route.ts), [controlled preview](../app/api/record/public-preview/route.ts) and [transcript](../app/api/record/transcript/route.ts). Before private reads, each handler requires an active onboarded owner. Before release it checks the same learner pathway again, including after rendering either PDF. Failed checks withhold the response with a private 403.

On 45966e62 the [six delivery paths](../tests/unit/application-workspace/record-delivery-access.test.ts) passed six stable sessions and failed all 36 denial and access-change cases. After repair, 42/42 passed plus seven learning and preview checks and 23 pagination and export regressions. Four font-dependent cases were excluded because the GitHub connector could not transfer the repository font. Auth, database and new PDF renderer fixtures were simulated. Changed-file lint, isolated TypeScript and diff checks passed. No hosted, independent or release credit.

Local SHA-256 logs · initial `d6f36f8bbd3c2e01288e20bca0b6807b720c673098bb94b8104f438359decf4a` · delivery `5e3703d962df831aa74e4c0c63875ad82abec08c3e8c220bbee0f426041e92e0` · paging `be06e6dc846a0a076e85d731d7566eb8660fb8da785c1270275651d811b69c04`.

## DSR owner permissions · December 26, 2026

Records Engineering owns the [seal handler](../app/api/record/seal/route.ts) and [registry adapter](../lib/playbook-record/seal-store.ts). Owner operations require an active onboarded learner. The pathway must remain current before list delivery, before invitation creation, before mail handoff, before registration and again before file delivery. A change after invitation creation triggers cancellation. A change after registration withholds bytes and preserves the registry entry. These checks do not make separate calls atomic. The invited supervisor still follows a separate decision path.

On 009554f6 nine of ten [new scenarios](../tests/unit/application-workspace/seal-owner-access.test.mjs) failed. The repaired set covers 26 distinct cases across targeted runs using a [disposable database](../tests/unit/application-workspace/dsr-fixture.mjs) with the issuance migration, ephemeral keys and simulated auth, mail, PDF output and RPC transport. Three learner pathways completed synthetic issuance. Fourteen other roles were denied learner operations, including operators with learner mode. Four [supervisor screen tests](../tests/unit/application-workspace/dsr-supervisor-route.test.tsx) also passed. The original font-dependent PDF integration case was not run. Lint, isolated types and diff passed. No hosted evidence, live signature, email, activation or release.

Local SHA-256 logs · initial `8b05faee8ca47ff22c7220c6b05f31822c25cfed4f61267e2805079662cd5b62` · repaired `554f0afb19439afa407776149e16c5717c19933a87db2bfa638d2b303cc94085` · added roles `2bef3baab4e34e350fe80b0270893fe841ca05e0c89bb8780f6ca7fd9011592f` · changed stages `397a3072a3b88d0aeea62e877b800790634097ee76ad504bfb1d810fdbe1aed1`.

## DSR signature panel recovery · December 26, 2026

Records Engineering maintains the [learner panel](../components/playbook-record/SealPanel.tsx). Submission now checks the selected entry and explicit consent even if native validation does not run. A duplicate verified digest suppresses the seal form. A learner-side 403 asks the user to reopen their Record with an active account and preserves an already acknowledged send. Supervisor requests stay separate.

At 4fedee15 all five [new panel cases](../tests/unit/application-workspace/dsr-recovery.test.tsx) failed. After repair, 28/28 panel and [supervisor screen](../tests/unit/application-workspace/dsr-supervisor.test.tsx) tests passed using jsdom and simulated requests. Changed-file lint, isolated types and diff checks passed. No hosted, device or release credit.

Local SHA-256 logs · initial `ce3525cf93eb6f0721a1b5435fa1855528716b7b7c38f765581c520aeddacb77` · repaired `863df6f55dfce63285fee8a96be0ed3c8b0d0f706ae5dd552b23d8a5bb3fa65d`.

## Issuer access and failure handling · December 26, 2026

Records Engineering owns [the issuer API](../app/api/record/issuer/route.ts) and [the database boundary](DATABASE.md#record-issuer-account-status--december-26-2026). Issuers still require independent assignment. The API returns a private 403 on a database denial, rejects ambiguous query parameters and withholds details on transport failures. A missing decision response does not trigger a second write.

On 12ac236e all six [handler cases](../tests/unit/application-workspace/issuer-access.test.ts) and the extended database case failed. The first repair passed 13 handler and UI checks but a SQL delimiter error prevented loading the migration. After correction the [PGlite case](../tests/unit/application-workspace/record-evidence-authority.test.ts) passed. Local total 14 distinct checks. Auth and transport were simulated. Lint, isolated types and diff passed. The prior full build stop remains. No shared schema, hosted or release claim.

Local SHA-256 logs · original `28449a2dcd9f06d5c43010112a759239311626427a4d4bc0201b15697225c2a6` · intermediate `246d3e28a23a7d0a41702f89fa42b76eeb0b33fe89c9e724e4cb7c67709567b4` · database correction `246b131e40c52a1600bdd027794c4bc670b8e62b5beb4c0936d49d024c3025a2`.

## Issuer decision screen · December 26, 2026

Records Engineering maintains the [issuer screen](../app/record/issuer/page.tsx). The visible queue is scoped to the current signed-in identity. Switching accounts, hiding the page or leaving it removes the form and discards prior responses. Same-account token rotation retains the open review. The screen refuses mismatched owners, duplicate scope IDs and invalid decision types before showing any assignments.

On 786db69d six of seven initial [session tests](../tests/unit/application-workspace/issuer-session.test.tsx) failed. After repair, 17 local cases passed across session, expiry and review suites. One added delayed decision case passed separately. Seven review cases overlap the preceding API checks. These are jsdom tests with simulated sessions and requests. Targeted lint, isolated types and diff checks passed. No connected or device claim.

Local SHA-256 logs · initial `d4e904527265e7ca9fb7a7e8a29fde979b4a0b6d2c2b265a269bdd37b5edc42f` · repaired `90f445f2dceda1e27b293cd1f2ab512c8d626082d3717950b2780bd622935883` · delayed decision `a0eeaaac9a0337585811d228053952cdcd992ec80d46d0fd6b6b9e773b1c646f`.

## Shared Record access · December 26, 2026

Records Engineering and Privacy own [recipient delivery](../app/record/shared/[token]/route.ts) and [link retirement](RECORD_PUBLICATION.md). The handler withholds private errors and distinguishes temporary failure from an unavailable link. The [database-backed route checks](../tests/unit/public-profile/shared-record-access.test.ts) use PGlite and simulated transport with synthetic users.

At 241f804f seven of nine initial cases failed. Eleven route and provenance cases passed after repair. Three of four added cases passed before an expiry fixture tried to edit an immutable decision. The corrected fixture seeds a separate historical decision and link. Both expiry and revocation passed. Total 15 distinct checks including the [two provenance checks](../tests/unit/public-profile/shared-record-provenance.test.ts). Lint, isolated types and diff passed. No shared schema, hosted, device or release claim.

Local SHA-256 logs · initial `a5d0c72e63bbd996433c1d3090642b22d9d899bbea184775a71bf64efbee5982` · repaired `1351bf8839a2315ca19ad78b26f5958024776aef68f51f9f888967c79a03a987` · added cases `828b82009016f4aedbde53f8a9cd7ec07797f22e35248975d9657a292d1aca6c` · expiry correction `d13cee568cb5f50b8dd26dc954c4ccdaa8bc51cf256b19a76e67c6e6df6cc18a`.

## Portfolio share API · December 26, 2026

Records Engineering owns [share history and creation](../app/api/portfolio/shares/route.ts). Creation now requires an explicit scholarId matching the session, a supported selection of Boolean fields and a valid optional future expiry. History and creation check for an active onboarded owner and unchanged pathway before returning links. The creation response must contain one active opaque link and honor any requested expiration instant. An uncertain write may already have committed. Check saved links before taking another action. No automatic retry or revocation is implied.

On 1be0e1ca the first 28 [local cases](../tests/unit/portfolio-sharing/share-api-owner.test.ts) exposed 26 failures. After repair all 28 passed. Two of four added cases exposed missing or changed expiration values. The affected subset passed after correction, including equivalent UTC offsets. Total 32 distinct cases. Targeted lint, isolated types and diff passed. Auth, data and RPCs were simulated. This change covers the API only. The separate direct media kit RPC flow, hosted access and connected role journeys remain unverified here.

Local SHA-256 logs · initial `ea17a556d80db8681e8f7df2b66e71d58be35de8484f155a7ee37164f027b565` · repaired `d40d2180f7056b66333d50956c17bf49d563792c44eeabb3211c571a0ced82e9` · expiry `e66d0300e45b8c98c87466e58fa915025d2f7dd0c6e6a0cab4f459be42f5c511` · corrected `8a589155e9b7ccdb8ce0a6f6d9178383dab8534233cd321716ad2aacb2a8be50`.

## Media kit link creation · December 26, 2026

Athletics and Records Engineering own [the media kit screen](../app/recruiting/nil/media-kit/page.tsx) and [owner-bound API](../app/api/portfolio/shares/route.ts). Creation now sends the signed-in owner, section selection and expiration to the same-origin API. Require a matching active link receipt and check saved links before presenting the link. Reconcile uncertain submissions before another attempt.

At 06cd38df three [new cases](../tests/unit/portfolio-sharing/owner-revocation.test.tsx) failed. After repair all 20 cases passed locally, including the screen calling the actual POST handler through a test adapter with simulated authentication and database. Direct database access, hosted operation and physical devices remain unverified. No commercial activation.

Local SHA-256 logs · initial `d5ea78e2dfd9498238a468526d242d12d7beeaed696d2010aefe47c2a00217f2` · final `16f1d430084674b793e4194c681e4248f740e440ad0462e09862b0bca8e8bc67`.

## Direct media kit access · December 26, 2026

Records Engineering and Privacy own the [direct database guard](DATABASE.md#media-kit-sharing-eligibility--december-26-2026). On d74d61ab the [extended creation and lookup tests](../tests/unit/portfolio-sharing/portfolio-share-creation.test.ts) initially hit a fixture SQL quoting error. After fixture correction an inactive owner could create a link in both extension layouts. The first verification kept a synthetic peer session during owner setup. After restoring the owner, both PGlite cases passed with unchanged function identities and grants. Changed-file lint, isolated types and diff passed. No hosted claim.

Local SHA-256 logs · fixture `6dd1476f5bfb625d110d4093ee1d6812e004952733ffe1e4e8d39426904c7b4d` · baseline `a23f9dbd72730ff12b92565c728b2a4292878183340ef72b66bdaa2b66256a65` · peer session `4207eca592e20b0e17a6c921740ca396c340a24aa5ee9928f2192e5041aac153` · repaired `98d217167a3101c0d6bfee987dbbfe3aa2c7c5ee6c86f43d41eafaa2bd092a75`.

## Portfolio recipient boundaries · December 26, 2026

Records Engineering and Privacy own the [recipient screen](../app/portfolio/[shareId]/page.tsx). A new account clears the prior projection before a new lookup. Signing out cancels pending reads and leaves the screen closed until sign-in or reopening the public link. The recipient and creation API share [one section validator](../lib/portfolio-sharing/mediaKitPacket.ts). The screen rejects multiple rows or invalid selections and hides unselected fields. The database remains responsible for the actual disclosure boundary.

At 94ddfa1a all seven new [recipient cases](../tests/unit/app-shell/portfolio-history-withdrawal.test.tsx) failed. After repair all nine recipient cases and all 32 previously counted API cases passed. Auth and RPCs were simulated. Targeted lint, isolated types and diff passed. No hosted or device claim.

Local SHA-256 logs · initial `831ab584369faffb774160a79de2ac9f9636f930af3a29d98e3acefc7be960df` · repaired `e8b1ecf0cdc1862dc9b7562647f257ec49e611190cc9c0e178479be5637a0d81`.

## Private application portfolio PDF · December 26, 2026

Records Engineering owns the [portfolio export](../app/api/portfolio/pdf/route.tsx). The server checks the signed-in active learner and pathway before and after rendering a personal, unverified draft. Only the [selected résumé sections and optional reflections](../lib/opportunity-toolkit/packetDraft.ts) are accepted. This replaces the sample JSON and arbitrary recommendation payload. The draft is never a verified Record or signed letter. No record lookup, persistence, mail, public share or activation. Downloads use a fixed filename and private no-store response. The 64 KiB request limit is enforced as the body arrives.

At 1416fb9c the [26 initial handler cases](../tests/unit/opportunity-toolkit/portfolio-pdf.test.ts) failed. First repair passed 26 but lint rejected JSX in a try block. Moving rendering to a helper and adding length and pagination cases yielded 28 local passes. PLAYBOOK_PACKET_TEXT_CHECK=1 enabled Poppler extraction of a real multipage synthetic packet and verified order, omissions and page notices. Auth and profile reads simulated. Targeted lint, subset types and diff clean. Unicode font, full build, connected delivery and device proof remain open.

SHA-256 logs · baseline `de9c66a6d21929b68a28be75af4f288db4456d26d6cc780d32424458eb659432` · initial repair `d8fd3325374eb22eaf031e0add3145e9db879dd571e2fd6ed1a0f60440ce7d51` · lint failure `a666557d9fc5e4a75a0d8a9b6b970bdcc1085c691125d8654e4cc652b5a87ae5` · final `fd1d3ca2e0f33eb85da74446db68f1748ee08340cda09a004dfce9d4104fccd3`.

## Opportunity Toolkit portfolio preview · December 26, 2026

Pathways and Records Engineering maintain the [toolkit](../components/opportunity-toolkit/OpportunityToolkitDashboard.tsx) and [PDF route](../app/api/portfolio/pdf/route.tsx). Personal drafts are scoped to the session user. Preview explicitly sends only the name, headline, purpose, included résumé sections in the selected order, optional reflections and owner ID. Examples and recommendation letters are excluded. Account changes and page exit clear the draft. A changed selection or hidden tab cancels pending delivery. The private preview uses the existing Save PDF dialog. There is no automatic share or commercial action.

At 56530aba ten [screen cases](../tests/unit/opportunity-toolkit/packet-download.test.tsx) failed. After wiring, those ten and seven toolkit regressions passed. An additional jsdom case exercises the actual POST, renderer and preview dialog through simulated auth and fetch with browser URL and modal stubs. All 11 screen cases passed together. Local total 18 distinct checks. Changed-file lint and subset types clean after removing an unused mock argument. Hosted browser and physical download remain unverified.

SHA-256 logs · initial `30c9ab1bfebf95ed992135f71fc593316cd827f4433d097ed396ed3d04783ccb` · repair `afafab6529469b7071b76464f814e363b2581ce03239fcfc7f794c34033875b3` · screen suite `ab01f01efe570e60c2d827a23f920558b1095abfd5d7e133b4c36f3dbea047a8`.

## Current community agreement receipt · December 26, 2026

Identity Engineering owns the [community consent route](../app/api/verification/community-consent/route.ts) and [vetting introduction](../components/trust/CommunityVettingJourney.tsx). Only a confirmed current account and version with a valid recorded timestamp can advance the introduction. A write must match the account from status lookup. Its receipt must match a separate read of the stored row, including sub-millisecond precision. Missing or ambiguous responses keep verification locked. Check status reads again without repeating the acknowledgement. The existing policy and database are unchanged. This receipt does not approve a partner, publish policy or authorize a commercial operation.

At 933786ef all 26 initial [API](../tests/unit/brand/community-receipt.test.ts) and [journey](../tests/unit/brand/community-vetting-journey.test.tsx) cases failed against the stronger receipt contract. The first repair passed those checks but types flagged nullable data. After explicit null handling and three added cases including account change during recovery, 29 local checks passed. Targeted lint, isolated types and diff clean. Simulated database and HTTP replies only. Hosted persistence and independent acceptance open.

SHA-256 logs · baseline `429ccba855489efdb108850b08e84e25b08c2e76c4c640693e03880084017682` · first repair `5502d5c4b0255dda768629031e3f93bce0f3c545e15f1b2ecd72fad53aca2330` · type failure `f2e40fd17b3e9d4aa870389cad87361c734a641152bbf860c6697ade3b8fa1e5` · final `c6d5f6e8c0f61d1c056cf010e2e09a2d912ff2482726b3f3c6c4ea84e481448f`.

## Verification dashboard session changes · December 26, 2026

Identity Engineering owns the [canonical role identity boundary](../components/role-os/CanonicalRoleIdentityBoundary.tsx). Require a matching active profile, completed onboarding, the intended canonical route and a non-operator account before mounting the child. Clear the previous screen on account changes, sign-out and page exit. Discard late replies and recheck persisted history restores. Same-account token rotation preserves edits. This UI check cannot replace backend authorization or certify every role.

At 8e947595 ten new [lifecycle cases](../tests/unit/onboarding/verification-dashboard-role-boundary.test.tsx) failed. After repair 13 checks including the three educator regressions passed. Three additional focused recovery cases passed separately, including a clean replacement form. Simulated auth, profile, router and page events only. Targeted lint, isolated types and diff passed. Full connected role journeys remain unverified.

SHA-256 logs · baseline `0ffcf008501f91ebb092ad856e7a43710354f465876f30f544eb0cc200451d50` · repair `383696239b774d9ca19ef6502dfbb8acfecfdef45e6e0e02ba5bc9f3f36172a2` · recovery `2bc2471f111737ba8141bb461ad2de0e7ca4a489ea7f92ff01961eb248888bc8`.

### Supervised group permission changes · December 26, 2026

Community Engineering owns the [inbox](../components/messages/InboxV2.tsx) and [choice handler](../app/api/groups/consent/route.ts). A vote only records the current actor's choice. Discovery and contact remain separate. The handler compares the submitted viewer with the authenticated user, writes through the existing RPC, then reads the saved choice back before acknowledging it. Clients without a viewer binding must refresh. No guardian label reveals the learner's group name. The inbox drops group history while saving, ignores prior reads and requires a read-only check after an uncertain result. Account changes discard the controller.

Local evidence on the QA change based on 273b52fc. The [route suite](../tests/unit/messages/supervised-consent.test.ts) passed 26 cases after 22 failures. The [inbox suite](../tests/unit/messages/group-inbox-invalidation.test.tsx) passed 16 cases after nine original failures and six stricter duplicate-read failures. The [SQL suite](../tests/unit/messages/group-choice-sql.test.ts) passed six cases using the shipped consent and invalidation definitions in disposable PGlite with synthetic parent tables and the authenticated role. Sessions, HTTP and realtime events are simulated. These 48 checks do not certify the full schema, hosted transport or a release. Targeted lint and isolated TypeScript passed. The prior subset build stopped at the cached Next.js 16.4.2 security check. The repository pins 16.4.6. No retry or bypass.

Local log SHA-256 fingerprints for comparison, in execution order

- Route initial 64ac5a9c256b3a16e25e6ad5b6ca97c32e7c6014acf22a5fbec720a552989fb5
- Route final 44d5fffc9a628beba09e1cefe9de929ce0a3761ab858f2b74290711a2d54a02c
- Inbox initial 847b4f5aeed18ddad4a4642127204d46d78e4955c3c7a28d003b1a3379e2fe0e
- Inbox intermediate b59e80954f44caaf62afc2a8f7640454d18154fab7ca4cdfdb8a88e71419983f
- Recovery initial 1d414cb941018e58e91da6dd15d4d0d40d14237e8edbd1c74c5e7fae1444fbc6
- Inbox final 4f98cc428dd9d24e07519f50a328cbd2dc919560ab190fec436650cadea000dd
- SQL 81dbe9f6ed6ce862073b3c11ee9fbc5629227d033f35dd386569299978ec77e5

### Group message delivery and retries · December 26, 2026

Community Engineering owns [group send and replay](../app/api/groups/messages/route.ts) under the [group messaging specification](ENGINEERING/MESSAGING_GROUP_MESSAGES_SPEC.md). The request key belongs to a sender across conversations. A duplicate can only return the same visible, delivered message after checking the current conversation, sender, normalized text and exact attachment set. Conflicts and unresolved sends return 409 for refresh without rebinding files or publishing again. A pending message still requires reconciliation if the first delivery was interrupted. A new send checks the staged row and the final delivery row, then reloads authorized history. Responses withhold internal database and transport errors.

The [replay suite](../tests/unit/messages/group-message-replay.test.ts) initially found 21 failures, then eight more in receipt and access checks. On the change based on b9244e1f, all 33 handler cases, five group authority checks and three private response cases passed locally. Synthetic DB and transport doubles only. Targeted lint, isolated TypeScript and diff checks passed. No hosted delivery or independent verdict. Prior build stop preserved.

Local log SHA-256 fingerprints

- Initial 99e80398c848f3c632980b1af43bd815ba4c011db4fe619e3d451da775ea0481
- Intermediate 1f32bf636f3deae9705ca09e375fcff2921c734f71ad2679a41777843313a0af
- Selected contracts 3eba10474a26dae949a8e765ee6759d84a9b00914fa874807d4829666a452a07
- Receipt failures d5bc6f2efc21061de151d9e265d22d660d3ceea63dfccda5eb338dbf4ffd591c
- Final 06cc5c7a9f9f94b5c4e980943c2c4542c5dd50dc21370f99b7740efa86f8de12


### 2026-12-26 · Community safety re-signing · Identity Engineering

Profile and onboarding now share a confirmation check. A change requires a new event ID, followed by an account, role, version, decision and receipt readback. Compare actual instants at PostgreSQL precision. An uncertain response offers a fresh read without replaying the choice. This covers community safety only. Guardian consent, general contracts and activation remain separate.

Local synthetic evidence using Vitest with --no-file-parallelism

- tests/unit/profile/my-agreements.test.tsx
- tests/unit/profile/my-agreements-db.test.ts
- tests/unit/onboarding/start-safety-recovery.test.tsx
- tests/unit/onboarding/safety-choice-database.test.ts
- Six selected regressions failed before the fix (90 filtered). Log SHA-256 f75e483fa6a41a21fbc4fd4dddd21d60e9e3e1d1e6fae4e38635aba487af93f7
- 136/136 passed after the fix, including simulated re-signing through /profile for all 15 public roles and isolated database contracts. Log SHA-256 4b84967c427c96b6e3159b49e37bac9443d6046f27cb03ce1da467dc0b06b09c

Targeted lint and isolated TypeScript checks passed. Locked build stop preserved. No hosted, device or independent verdict.

### 2026-12-26 · Confirm the saved onboarding result · Identity Engineering

Both onboarding handlers now require exactly one completion result and a matching owner profile, current role, completion flag, verification status and instant. They withhold destinations on conflicts and suppress private failure details. Community Partner continues through the shared handler. A completed profile does not grant role access. No schema or activation change.

Local synthetic evidence using Vitest with --no-file-parallelism

- tests/unit/onboarding/activation-outage-recovery.test.ts
- tests/unit/onboarding/confirm-completion.test.ts
- tests/unit/onboarding/community-partner-public-contract.test.ts
- tests/unit/onboarding/profile-authority-hardening.test.ts
- tests/unit/onboarding/start-client-cutover.test.ts
- tests/unit/onboarding/completion-registry.test.ts
- tests/unit/onboarding/safety-choice-database.test.ts
- Initial 24 failures and one pass covered ambiguous responses, wrong owners, mismatches, private errors and caching. Log SHA-256 f27ea26c7b972546b0b16103da5e05d3895ef27a3958c4b75c88ea2e895e81e1
- Interim 48/48 across five files. The completion registry suite was absent locally and fetched from the QA parent before final verification. Log SHA-256 026e11db392a706b3609e150d00552a582c120b7a900c64ba00cb6a6428bd057
- Isolated Scholar handler returned 500 instead of 202. The PGlite adapter now returns PostgreSQL JSON timestamps for both reads instead of JavaScript Date objects. Failure log SHA-256 4f164b5b0adc6a764d6f5acc3de64024a42a2cad34d3930ae87b5f297c472f7d
- Final 55/55 across seven files. Includes one repeated database case from the re-signing suite. 190 distinct cases across the two changes. Log SHA-256 06cea74db437c6d428ce8e6c38bbe26d095f366f3f2eeaa1fd204abca584473f

Targeted lint and isolated TypeScript checks passed. Real handlers with synthetic authentication, isolated SQL and simulated transport. Hosted recovery, connected journeys, locked build and independent acceptance remain open.

### 2026-12-26 · Start Here recovery · Identity Engineering

Start Here now requires an unambiguous calendar instant for both completion responses and subsequent status reads. Do not navigate on impossible dates, absent time zones or unsupported precision. The shared setup and invitation request helper rejects pre-cancelled work, discards late results and removes its listener on settlement.

Local synthetic evidence using Vitest with --no-file-parallelism

- tests/unit/onboarding/start-safety-recovery.test.tsx
- tests/unit/invitations/decision.test.tsx
- tests/unit/invitations/inbox.test.tsx
- Initial six regressions failed (38 filtered). Log SHA-256 b95ee5e5e896ba5532c2f1ebe6ac34b617bce3e0a0d97241f667e73e79dd25b0
- Intermediate 100/100. Log SHA-256 bb8c92cac7e7fa435c27446176776d0d67e5a3d06bb52d09de6a068854a4e867
- Final 101/101 including cancellation during dispatch. Log SHA-256 efaea30542e7a88645c8c739bbfb8015bc26407116d1d691f52149ea156dd8b7

Targeted lint and isolated TypeScript checks passed. Across the three related changes, 136 + 55 + 101 less 39 overlapping cases gives 253 distinct local checks. Simulated transports only. No hosted, release or independent verdict.

### 2026-12-26 · T04 local recovery sign-out · Auth owner

After password change or recovery expiry, require an explicit empty session before declaring local closure. Keep the retry limited to sign-out when the provider cannot confirm closure. Protect any replacement account. This is browser-local cleanup, with no claim of global revocation.

Synthetic Vitest checks using --no-file-parallelism

- tests/unit/auth/recovery-cleanup.test.tsx
- tests/unit/auth/recovery-window.test.tsx
- tests/unit/auth/recovery-retry.test.tsx
- tests/unit/auth/password-reset.test.ts
- Six new regressions failed before the fix, 19 filtered. Log SHA-256 da3f48a6b0ad59edb8d86df695b6ff91ec19eeaa45ee8d076296ebf639e3d3fe
- 49/49 passed after the fix. Log SHA-256 38d84eaae53076448252c9038be6dad8315d08c5f7972f1267a84f3d50f33968

Targeted lint and isolated TypeScript passed. Simulated Auth only. Hosted provider rejection, connected session lifecycle and independent T04 acceptance remain open.

### 2026-12-26 · T04 private session return · Auth owner

Pause the private subtree when the document leaves view. Ignore local activity until the current account has been checked again. The same verified identity can resume a draft within the idle window. Drop stale responses and discard the previous draft on an identity conflict. Server authorization remains necessary.

Local Vitest checks using --no-file-parallelism

- tests/unit/auth/session-return.test.tsx
- tests/unit/auth/session-lock.test.tsx
- tests/unit/auth/sessionTimeout.test.ts
- tests/unit/onboarding/private-session-boundary.test.tsx
- Initial six failures and eight passes. Log SHA-256 06a93106ba8667ec290ee93c45e4db19a4e5e0ec441423ef697ab9a7550a28f2
- Initial fix 62/62. Log SHA-256 0042216729fc8e682867379cb4915babaaa39c13e801d5c87a6657aebbfb6f6c
- Final 65/65 including signed-out, changed-account and overlapping history restores. Log SHA-256 cb8f9522fb79a9d58fb147b1579cf59c994b00e8526bb5f7b348b50310c0bb00

Targeted lint and isolated TypeScript passed. Synthetic sessions and simulated browser events only. The DOM simulator cannot follow cross-document navigation. Test real redirects, cookies, multi-tab suspension and provider revocation on an approved isolated target before connected acceptance.

### 2026-12-26 · T04 abandoned verification callback · Auth owner

Ignore late results after the callback unmounts. The callback cannot cancel an already submitted operation. It must not initiate further profile work, sign out a replacement, renew idle time or redirect after departure. Removing query credentials still permits the original exchange to finish on the mounted page.

Local Vitest checks using --no-file-parallelism

- tests/unit/auth/session-signin.test.tsx
- tests/unit/auth/email-verification.test.ts
- tests/unit/auth/callback-role.test.ts
- tests/unit/auth/verification-handoff.test.tsx
- tests/unit/onboarding/profile-authority-hardening.test.ts
- Five selected regressions failed, 58 filtered. Log SHA-256 662bcb505dee5141df7aa41259a6c1630e3e19ebef78d22478fb5665fb298fc2
- 104/104 passed after changes. Log SHA-256 563665cba99e149acaef411cedbd2f807539f4766eb27c7ad57600d792792ec5

Targeted lint and isolated TypeScript passed. Simulated authentication and browser behavior. T04 needs connected proof against an approved isolated revision. No provider call, mail delivery or release.

### 2026-12-26 · T04 two-window session exercise · Auth owner

The offline exercise bundles the actual SessionGuard, timeout rules and styles with synthetic Auth. Use `node scripts/qa/launch/isolated/session-browser.mjs` with Playwright Chromium or CHROMIUM_PATH. It uses an intercepted .invalid origin and no provider credentials. Clock and history transitions are simulated. Browser mode checks two tabs, warning layout, extension, expiry and a failed global and local sign-out at three viewport widths.

- Chromium launch failed before assertions because the installed wrapper could not find its executable. No browser or mobile pass. Log SHA-256 44d6e343070de2c255255a351db4e4752bbe182c0dd4ade7354df4eba4e7840d
- Explicit `--dom` mode passed one local two-window simulation. This uses synthetic storage delivery, focus and clock changes. It does not verify native tab scheduling, cookies or layout. Log SHA-256 58d2f4f38fe5dfa56570a3af324851667bdd8305e25ea1daa9644322ac33d9d3

Node syntax, bundling and targeted ESLint passed. Keep connected T04 on hold until the approved isolated target, real browser, provider controls and independent evidence are verified.
### T04 interrupted private sessions · 2026-12-26

Auth owner. [SessionGuard](../components/auth/SessionGuard.tsx) locks the workspace after 15 seconds without a verification response. An invalidated response cannot restore the prior viewer. An unresolved expiry sign-out offers a reload without refreshing the idle clock or starting another simultaneous sign-out. This deadline controls the interface and does not certify provider revocation. See [offline evidence](../scripts/qa/launch/t04-interruption.json).

The sign-in and callback interfaces stop waiting after 30 seconds. They require explicit recovery and discard late UI continuations. They cannot cancel an exchange already received by the provider. The active Scholar selector clears retained names and invalidates outstanding reads during page history transitions. Fresh relationship data still requires a verified viewer and the existing subscription checks.

The integration exposed stale offline profile projections, missing identity listeners and old readback expectations. The corrected fixtures retain denial checks, distinguish interrupted reads from revoked access, and select the same owner identity and active status as the application. No shared grants changed.

### Invitation restoration · Auth and Support Network · 2026-12-26

[InvitationCenter](../components/invitations/InvitationCenter.tsx) retires sender access, contact fields, private codes and links when Activity disconnects. On return it reads current permissions and pending rows. No automatic resend or withdrawal occurs. An aborted request may have committed. Confirm status before sending again. See [sender fixtures](../tests/unit/invitations/sender.test.tsx).
