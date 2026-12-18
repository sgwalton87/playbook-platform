# Private course survey storage boundary

- **Owner:** Playbook OS Engineering
- **Last updated:** December 18, 2026
- **Purpose:** Persist an authorized submission or skip once, independent of course state.

The server-only writer can now bind to a parameterized PostgreSQL executor via `createPostgresCourseSurveyWriter`. There is no default connection binding, public RPC, app route, migration run on a real database, or production flag. The dedicated `course_survey_private` schema is outside the exposed Supabase schemas. Public, anon and authenticated roles have no schema or object grants. The trusted writer role can insert and retrieve existing fingerprints for retries, but cannot read answer values or mutate receipts. The SQL function is SECURITY INVOKER.

The receipt and answer rows are separate and share a phase-specific opaque HMAC slot. One database transaction inserts both, or neither. A skip has no answer row and no pairing value. If explicitly authorized in server context, a submitted receipt can carry a separate pseudonym specific to that learner, course and revision. It is the same for the before/after pair in that context only, not a reusable user ID. No cross-course linkage or raw user ID is stored. Unmatched after data remains descriptive; this storage does not prove learning gains. Anonymous workshop responses are outside this design.

Before live use: verify authoritative first-entry/current-revision completion and authorization; select the least-privilege production DB role without granting client access; establish key custody and rotation with receipt continuity; confirm free-text minimization and retention/deletion; rehearse grants on the complete staging migration chain including any role memberships; restrict any future reporting to approved, small-cell-suppressed aggregates and forbid raw answer exports. The learning record, credit and credential flows are untouched.

Related: PR #501 writer contract; PR #500 lifecycle scope; `supabase/config.toml` API schema list.
