# Profile visibility after blocking

Playbook Engineering · 16 December 2026

The [profile block migration](../supabase/migrations/20261216202000_profile_block_visibility.sql) checks the existing two-way block predicate on each signed-in profile lookup, Feed author identity lookup, Network directory search and public profile link lookup. Either account can block the other. Unblocking restores visibility only when the original publication and consent requirements still hold.

A block applies to accounts. Signed-out visitors can still see an opted-in public profile. To withdraw public visibility use [Make private](PROFILE_AUDIENCE_WITHDRAWAL.md). This change leaves posts, file access and independent share links under their existing rules.

Run the [database regression](../tests/unit/public-profile/profile-block-visibility.test.ts) to check both directions, owner access, anonymous access, unblocking and withdrawal. If a reader regresses, keep the block predicate in place and correct that reader through a reviewed forward migration.
