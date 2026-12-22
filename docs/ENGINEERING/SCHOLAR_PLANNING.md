# Scholar planning and private exports

Playbook Engineering · December 21, 2026

## Purpose

[Journey](../../app/journey/page.tsx) separates fictional budget practice from career research. The weekly exercise uses two sliders and arithmetic only. No free text, advice, publication, feeds or personal account data. Keep expert review and pilot authorization separate.

The local wage release list starts empty. A release must match the career, include an area and annual median, have a BLS OES source URL and explicit review and validity dates. Review ends at the start of the stated UTC day. The reviewer must confirm the source, occupation, validity period and any usage costs before adding a release. Test records do not describe real occupations.

## Database review

[Private database checks](../../supabase/tests/private_plan_history.sql) cover explicit career changes, restore, stale writes, owner separation, ordered credential excerpts, expiry, revocation and withdrawal. The [database handbook](../DATABASE.md) describes privileges. These checks simulate different actors in a rollback-only transaction. Production sign-in, cross-device history, tagged PDF accessibility, erasure policy and processor receipts remain outstanding. Do not enable sharing or deletion based on this test.
