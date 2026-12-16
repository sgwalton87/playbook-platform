# Mission dependency atlas

15 December 2026 · Owner — Playbook Platform Engineering

Active operators open the atlas from Administration, the primary menu or [Morning Review](staff-morning-review.md). The [server route](../../app/admin/mission-atlas/page.tsx) checks active operator authority before reading data and again before rendering. This is a read-only planning view. It has no direct integration with the coordinator, approval records or deployments.

## Configure the report

Supply the reviewed, compact JSON snapshot as the server-only environment variable `PBOS_MISSION_ATLAS_JSON`. Never use a public variable or commit an operator file. Leave the variable unset to open a private JSON file in memory on the operator's own device. This import does not upload or persist anything. It is labeled unverified. Reload to clear it. Without a valid snapshot the app displays no claims about progress. The server snapshot changes when the operator updates the environment and restarts the app. Check the displayed date and revision before relying on it.

The [parser and graph](../../lib/mission-atlas/graph.ts) define the input. Supply asOf (YYYY-MM-DD), revision (40 lowercase hexadecimal characters) and missions (43 unique numeric IDs, 1 through 43). Each row needs name, group, section, owner, status, criteria, next, evidence, prerequisite IDs in needs, positive PR numbers in prs and a nullable receipt. Accepted rows require a 40-character revision and accepted prerequisites. A valid shape does not verify an approval. Reconcile every receipt with the original evidence. Use only curated text suitable for all operators.

## Checks and recovery

Run the mission-atlas, navigation and morning-review unit tests. Verify the chart, all section tabs, keyboard navigation, imported files and print on mobile and desktop. Keep printed copies private. Compare current, individual and combined scenarios. Check that neither a scenario nor a merged PR can update the official ledger. Revert this route, module, navigation links and tests together for rollback. No migration is involved.
