# Foreground Scholar context withdrawal

Playbook Engineering · 20 December 2026

The sidebar uses the account already verified by SessionGuard and subscribes to a supporter-only invalidation row. The signal contains an opaque row ID, the supporter ID, and a revision. Only the opaque ID is part of the delete replication identity. The subscriber discards cached identities and fetches the authorized context again. Relationship and Scholar fields never travel on this channel. The read stays disabled until the subscription is ready, and subscription loss clears the visible identities. Focus and connectivity changes continue to refresh the authorized context.

After integration, verify with synthetic accounts and the isolated Realtime service. Keep one tab focused, revoke the relationship in a second session, and confirm identities disappear without an interaction in the first tab. Check reconnect, revoked or in-flight selections, two supporters and signed-out clients. Confirm the isolated publication includes the signal table and can deliver a revocation event.

## Connection readiness

Keep the selector empty until both the channel join and a successful postgres_changes system acknowledgment have arrived. Either may arrive first. Reset both when the channel disconnects. A database stream error alone clears the identities and invalidates outstanding requests even if the socket stays open. Require a fresh authorized read on recovery.

The [disposable delivery rehearsal](https://github.com/sgwalton87/playbook-platform/actions/runs/50689786906) exercised two independent supporters and checked revocation and signed-out denial. An [earlier run](https://github.com/sgwalton87/playbook-platform/actions/runs/50689415012) observed missing events after waiting only for the channel. See the [Realtime protocol](https://supabase.com/docs/guides/realtime/protocol) and [selector regression tests](../tests/unit/support-context/foreground-withdrawal.test.tsx). Verify the integrated foreground browser separately before release.
