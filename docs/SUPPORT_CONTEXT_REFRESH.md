# Scholar selector refresh

Playbook Engineering · 16 December 2026

The [selector](../components/shell/ActiveScholarContextSelector.tsx) clears identities on focus, visibility and connectivity changes. It waits for a fresh [authorized list](../app/api/support-context/route.ts) before displaying a name. Superseded reads and selections cannot restore an old identity or announce a stale selection. If focus or connectivity changes during a save, the selector waits for the save to settle before reading the authorized list again. SessionGuard handles persisted history restoration.

Verify with two synthetic accounts. Leave the supporter sidebar open, revoke from the Scholar account, then focus the supporter window. Check the name, avatar, options and compact title during a delayed response and after denial. Repeat with a still-authorized relationship. A connectivity failure can hide the selector until focus or reload. This refresh does not push remote changes to an uninterrupted foreground session.
