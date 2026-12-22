# Private connection categories

Playbook Engineering · 16 December 2026

The [migration](../supabase/migrations/20261216203000_private_connection_categories.sql) attaches private labels to the signed-in owner's side of a mutual connection. Labels grant no sharing, message or support rights. They never change Starting Five membership.

Call `get_connection_categories(connection_id)` with the owner's connection row ID. Keep the returned revision, initially null. Submit the full desired label array to `save_connection_categories(connection_id, expected_revision, request_id, labels)` with a fresh UUID per edit. Reuse the same inputs after a lost response. A stale edit or changed retry must retain the draft and prompt a fresh read. An empty array clears labels. Up to 50 distinct trimmed labels of 1–64 characters are accepted. Labels are per connection.

The private tables use row security with no client table grants. The connection primary key serializes edits. Receipts store a fingerprint and revision. Deletion of the owner connection cascades to both tables. Either direction of blocking denies reads, edits and retries. Unblocking a still-connected pair restores the owner's existing labels.

See the [database checks](../tests/unit/network/private-connection-categories.test.ts) and [database handbook](DATABASE.md). This adds storage and commands only. If rollback is required, stop client use and revoke command execution in a reviewed migration while preserving owner data.
