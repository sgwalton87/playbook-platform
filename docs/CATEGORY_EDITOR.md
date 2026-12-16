# Private categories on Connected
Playbook Engineering · 16 December 2026

On [Connections](../app/connections/page.tsx), open Connected and choose Edit categories on an existing connection. Select multiple labels or add a custom one. Deselect all labels and save to clear the list. These labels do not grant access to stories, support or messages.

The [editor](../components/network/CategoryEditor.tsx) requires the connection category commands in #449. It reads the owner's connection row by ID on demand. No labels go into browser storage. Only confirmed responses show success. A lost response can be retried with the same request ID. On a conflict, inspect the draft before discarding it and reloading the current selection. Unsaved selections stay in memory only while this editor is mounted. Access denial clears the editor.

[Component tests](../tests/unit/network/category-editor.test.tsx) simulate the command responses. Before integration, verify against the installed commands with two sessions and a peer. Test stale saves, lost responses, reload, block, disconnect and account changes.
