# Withdrawing a public Scholar profile

**Purpose** — Explain what changes when a Scholar chooses **Make private**.

**Owner** — Playbook OS Engineering

**Last updated** — December 25, 2026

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

## Confirming the member's choice

The [Explore page](../app/explore/page.tsx) uses the authenticated member's profile to label relevant capabilities. It resolves saved role aliases without granting a default Scholar pathway. The [privacy listing](../lib/platform/capabilityMap.ts) remains discoverable. A highlighted entry does not grant access.

The privacy page waits for one valid status row. It shows unknown visibility when a response is missing or contradictory. It only offers publication after a private result and a confirmed Scholar, Scholar-Athlete or Transition-Aged Youth profile. The member must check the consent box. The page rechecks identity and pathway before sending a publication request. It does not add a pathway lookup before withdrawal. The database retains its own eligibility checks for both commands.

The [receipt checks](../lib/portfolio/publicProfilePrivacy.ts) compare the command response with a separate read, including the version and timestamps. Withdrawing an existing publication must preserve the consent history and show a revocation. An account change clears pending consent. After a two-minute timeout, **Check again** reads status without resending the command. A command already sent may still complete.

## December 25 isolated evidence

- The [screen checks](../tests/unit/public-profile/privacy-controls.test.tsx) exercise the Explore server component and privacy screen with simulated identity and data responses. They cover 17 role labels, five learner aliases, uncertain results, sign-out and consent changes.
- The [database checks](../tests/unit/public-profile/profile-audience-withdrawal.test.ts) use disposable PostgreSQL with eight repository migrations and synthetic identities. Three learner roles could publish and withdraw. Fourteen other roles were denied publication. An obsolete consent version was rejected for each learner role. The separate audience case checks Feed, Network and public lookups.
- The [catalog checks](../tests/unit/platform-capability-map/capability-map.test.ts) check navigation and page sources. The test checkout included the actual pages for 71 available listings with 52 distinct destinations, including a dynamic course page.
- Before the respective fixes, 15 privacy checks, 22 role checks and nine Explore checks failed in separate runs. These are overlapping cases. Final local coverage comprises 52 screen checks, two database checks and eight catalog checks across focused runs. Filtered cases are counted only where separately executed.

The isolated source subset does not establish connected access, hosted database recovery, physical mobile usability, or independent acceptance. The full build remains on hold after the prior cached Next.js 16.4.2 stop. The repository specifies 16.4.6. Age, guardian, institutional and release requirements remain separate. No shared migration or production setting changed.
