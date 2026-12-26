# My Agreements in the role profile

Playbook Engineering and the Consent owner maintain this feature. Updated December 25, 2026.

## Scope

The [profile editor](../components/profile/RoleProfileEditor.tsx) offers [My Agreements](../components/profile/MyAgreements.tsx) for the existing community safety agreement. The member opens the panel to check the current version, decision, date and receipt. Editing profile answers closes access until a verified save or reload. A pending review never displays an old receipt as current.

A member can accept after checking the agreement, decline a new version or explicitly confirm withdrawal of a prior acceptance. Withdrawal records a decline. It does not revoke shared links. The [existing function](../supabase/migrations/20261224001500_onboarding_safety_choice.sql) checks the active owner, pathway, version and previous receipt. The client reads back the result before displaying it. A failed check prompts a fresh read without automatically replaying any decision.

## Saving a profile before reviewing an agreement

The [role page](../app/profile/role/page.tsx) and [athlete page](../app/profile/athlete/page.tsx) share the profile editor. A verified save advances the stored revision. Changes typed during that save remain visible and unsaved. On the role page, My Agreements stays locked until those changes are verified too.

A stalled load offers a fresh identity and profile read after two minutes. A save that cannot be confirmed leaves edits available for an explicit retry. Identical retries keep the request key after submission. A timeout does not cancel a write already sent to the server. Leaving the editor or changing accounts stops any outstanding freshness check from initiating a write. Sign-out or account replacement clears private inputs and hides agreements. A token refresh for the same account preserves the draft.

## Local evidence on December 25

The isolated source subset reproduced five failed save checks, three failed load checks and four failed account-change checks before the corresponding fixes. The final run passed 77 tests in seven files using `npm test -- tests/unit/profile tests/unit/onboarding --maxWorkers=1` on that subset. The [route checks](../tests/unit/profile/my-agreements.test.tsx) include the Scholar school and Scholar-Athlete team edit races. The [athlete field checks](../tests/unit/onboarding/athlete-abroad-profile-fields.test.tsx) cover the two editor modes. The disposable PostgreSQL cases include [retry handling](../tests/unit/onboarding/profile-command.test.ts) and [loss of edit access](../tests/unit/onboarding/role-editor-access-loss.test.ts).

TypeScript and the diff check passed. Lint reported one existing image warning in BrandPartnerLogoControl. The earlier build stopped on a cached Next.js 16.4.2 security warning. The repository specifies 16.4.6. Full locked build, browser, connected account switching and independent review remain outstanding.

## Start Here recovery · December 25, 2026

On the last step of Start Here, each community safety request has a two-minute limit. The **Check agreement again** button reads the current choice without reloading the page. A delayed write may already have reached the database. Checking never repeats a decision or finishes setup. Only an explicit Finish may continue.

Before continuing, Start Here checks the account, pathway, policy version, decision, receipt and recorded time against a fresh read. Finish rechecks an existing acceptance without writing another one. Conflicting receipts stop completion. The original event stays on file when a later decision replaces it.

[Recovery tests](../tests/unit/onboarding/start-safety-recovery.test.tsx) exercise 15 public pathways with synthetic sessions and delayed replies. [Database and route tests](../tests/unit/onboarding/safety-choice-database.test.ts) use disposable PostgreSQL, simulated authentication and disabled external activation. The Community Partner case goes through the static endpoint. A repeat submission must keep the same completion time and pending authority. No guardian, institutional or legal agreement is inferred.

## Finishing setup · December 26, 2026

Finish uses the signed-in role’s completion endpoint. A recorded profile can still require activation, a relationship or separate role approval. For pending responses, Start Here explains what remains and lets the user open the registered workspace. A completed learner response must identify the expected role, destination and recorded time. The client uses the registry for navigation.

A missing or uncertain response, including a response body that stalls for two minutes, offers **Check setup status**. That action reads the account, active pathway and saved completion status. Before offering the workspace it also checks the current safety receipt. A withdrawn or replaced receipt requires review. A confirmed incomplete profile can return to the saved answers. Checking never repeats the completion request. An aborted client request may still finish on the server.

[Start Here tests](../tests/unit/onboarding/start-safety-recovery.test.tsx) simulate delayed responses, a withdrawal and retries. [Role tests](../tests/unit/onboarding/role-endpoint-resume.test.tsx) check all public destinations and pending messages. [Legacy links](../tests/unit/onboarding/legacy-start.test.ts) exercise Next configuration and role binding in isolation. They do not run middleware or a browser.

## Verification limits

The [component cases](../tests/unit/profile/my-agreements.test.tsx) use mocked identity and database calls. The [disposable database case](../tests/unit/profile/my-agreements-db.test.ts) runs the safety migration against minimal synthetic tables, a fixed identity and a canonical-role stub. It tests school change, stale receipts, re-signing, withdrawal and event retention. It does not establish hosted enforcement.

Age and guardian requirements, institution-specific terms, licensing, upload consent, historical receipt exports and global enforcement after withdrawal still require separate evidence. No policy publication, approval, or commercial activation is included.

## Access changes during editing · December 26, 2026

Profile Engineering and the Permissions owner maintain the [shared editor](../components/profile/RoleProfileEditor.tsx). Initial load, the read before a save and the read after a save require the signed-in owner, an explicitly active account and the same supported public pathway. A platform operator cannot use a public profile mode here. Losing access clears answers, pending retry state and the agreement panel. Check the account again to load the current saved profile. A transient read failure still permits a manual retry. [Save command](../lib/onboarding/profileCommand.ts) permission denials never display backend details. The client cannot cancel an already submitted write.

On QA parent 42b18941 all 14 new targeted cases failed (58 excluded). An initial 76 local checks passed but TypeScript rejected unguarded access to the RPC error code. After narrowing the error and adding HTTP permission cases, 78/78 passed in [profile and agreement tests](../tests/unit/profile/my-agreements.test.tsx) and [athlete editor tests](../tests/unit/onboarding/athlete-abroad-profile-fields.test.tsx). Types and diff passed, one prior profile image warning. Synthetic responses only. Database enforcement, actual browser sessions, locked build and hosted proof remain open.

Local SHA-256 logs · initial `d4832b803be54866b49ec78e71fa09debe5049a56ef93e368e2546aa7989288d` · final `28534b241f93bf7a9eaeee29df6d0cb3c61df0e4cdafdf0702c5b4ce982d53b4`.

## Advanced Scholar access · December 26, 2026

Profile Engineering and the Permissions owner maintain the [advanced editor](../app/profile/advanced/page.tsx). Only the active owner on the Scholar or Scholar Athlete pathway can load the form. A session change unmounts private fields. The editor checks the account and pathway again before saving and before showing success. Photo uploads and profile edits run one at a time. The photo link also requires the active flag and matching role and profile mode on the update. Access loss cannot undo a submitted edit or an upload already received by storage. Storage policies and hosted enforcement still require independent verification.

On QA parent 472e7216, 14 of 17 [simulated editor checks](../tests/unit/profile/advanced-access.test.tsx) failed. An intermediate 17/17 passed but lint rejected a ref read while rendering. The final state-based implementation passed 20/20 with synthetic auth, profile and storage responses. Changed-file lint, isolated TypeScript and diff checks passed. No provider traffic, real browser, locked build or connected acceptance is claimed.

Local SHA-256 logs · initial `3df7e8d1bce99f232905d460e9ce05b74d2e8434c05ca2ba5f343d5d8e8a48de` · intermediate lint `34602b249df60e6a9add3b47030878dd99a4c3027d2dbb4697bfcd0414e75b38` · final `15dd19b8acdd6bd36e2a0a4e30584710a77233c73e52a3a2e033d6c23c16d6b0`.
