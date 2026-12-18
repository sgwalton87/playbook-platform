# Authenticated course survey write boundary

- **Owner:** Playbook OS Engineering
- **Last updated:** December 18, 2026
- **Purpose:** Bind verified application identity and a trusted course snapshot to the private survey writer.

Server composition now calls the existing `requireUser()` (Supabase verified identity) and `requireLearnerAuthority(..., { requireOnboarding: true })` before requesting a trusted enrollment/revision/lifecycle snapshot. Caller payloads contain only phase and submit/skip/answers; a course slug is treated as untrusted until it matches the server-owned snapshot. Any caller attempts to pass identity, mapping, revision, enrollment or timing are rejected. After requires confirmed completion at that published revision; before requires affirmative evidence that content has not yet opened, never absence of saved module progress. Neither path changes progress, credits, or credentials. A missed baseline cannot block feedback; unmatched feedback is descriptive.

The current course GET returns progress and a historical credential, not revision-pinned exposure, enrollment and completion evidence; course hydration also currently opens a module. Neither yields a valid authorization snapshot. No runtime provider is mounted or configured: an unbound service returns unavailable. A production integration must establish authoritative revision/entry/completion sources, serialize content entry and survey writes at the same learner/revision boundary, and keep the PostgreSQL executor within that transaction. Never implement late baseline by accepting caller state. Same-phase retries after timing eligibility changes need a separately reviewed receipt lookup that cannot insert late data.

Tests use the real learner-role check and the real server composition with a synthetic signed-in identity, timing source and transaction executor. No browser path, hosted database, live enrollment data or rollout flag is included. See #500 for offer timing; #502 for the private database adapter.
