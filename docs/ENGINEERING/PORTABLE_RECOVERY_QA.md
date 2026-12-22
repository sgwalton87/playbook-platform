# Private exports and recovery QA
Playbook Engineering · 2026-12-22

On a disposable runner the test uses separate signed-in sessions to check private downloads and revocation. A missing optional album store leaves the media count absent. Errors on an existing store still fail the read. The original resolver grants and owner restrictions apply. Reapply the prior resolver from 202608160069 to roll back this migration.

The Auth exercise uses the runner's self-hosted Auth image, enables breach checks there and restores the prior container. It does not change managed Supabase. Keep live release blocked until the deployed provider meets the same requirements. No real account deletion, email delivery, processor action or production release is authorized by these tests.

On a fresh database the export routes require both a missing-table response and database confirmation before omitting the optional activities source. A permission error, stale schema cache or unavailable confirmation still blocks export. Apply migrations before routes. Revert routes before removing the presence check.

The privacy owner authorized #513 for isolated testing only. The storage exercise uses a random private bucket and simulated records for access, content, shares, processors, backups and identity. It checks readback and peer preservation, rejects missing receipts and models a restore with an in-memory suppression list. It cannot verify external processor deletion, backup expiry or durable restore suppression. Use no real identities or files. The #513 reconciliation code is pinned to 71a4574e636cefa47b0847c54471f706bf6fc169.
