# My Agreements in the role profile

Playbook Engineering and the Consent owner maintain this feature. Updated December 24, 2026.

## Scope

The [profile editor](../components/profile/RoleProfileEditor.tsx) offers [My Agreements](../components/profile/MyAgreements.tsx) for the existing community safety agreement. The member opens the panel to check the current version, decision, date and receipt. Editing profile answers closes access until a verified save or reload. A pending review never displays an old receipt as current.

A member can accept after checking the agreement, decline a new version or explicitly confirm withdrawal of a prior acceptance. Withdrawal records a decline. It does not revoke shared links. The [existing function](../supabase/migrations/20261224001500_onboarding_safety_choice.sql) checks the active owner, pathway, version and previous receipt. The client reads back the result before displaying it. A failed check prompts a fresh read without automatically replaying any decision.

## Verification limits

The [component cases](../tests/unit/profile/my-agreements.test.tsx) use mocked identity and database calls. The [disposable database case](../tests/unit/profile/my-agreements-db.test.ts) runs the safety migration against minimal synthetic tables, a fixed identity and a canonical-role stub. It tests school change, stale receipts, re-signing, withdrawal and event retention. It does not establish hosted enforcement.

Age and guardian requirements, institution-specific terms, licensing, upload consent, historical receipt exports and global enforcement after withdrawal still require separate evidence. No policy publication, approval, or commercial activation is included.
