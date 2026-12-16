# Withdrawing a public Scholar profile

**Purpose** — Explain what changes when a Scholar chooses **Make private**.

**Owner** — Playbook OS Engineering

**Last updated** — December 16, 2026

The [privacy screen](../app/profile/privacy/page.tsx) calls `set_public_profile_visibility(false, null)`.
The [withdrawal migration](../supabase/migrations/20261216170800_profile_audience_withdrawal.sql)
qualifies the consent row’s revocation timestamp to distinguish it from the command’s
return field. The command records the withdrawal and makes the caller’s profile private
in one transaction. Repeating the request preserves the original withdrawal time.

On the next lookup, the Feed author link, Network discovery result and public profile
are unavailable to other viewers. A connected peer can still identify the connection.
That relationship does not grant the public profile link or access to private academic
fields. The Scholar retains access to their own record.

The [regression](../tests/unit/public-profile/profile-audience-withdrawal.test.ts) exercises
database reads with synthetic identities. It does not remove existing posts, recall
downloaded media, or test a browser cache or separate portfolio links.

See the [database handbook](DATABASE.md) for the broader access model.
