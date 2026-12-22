# Private network decisions

Playbook OS Engineering · December 17, 2026

## Purpose

A learner can reopen **My decision** for a current network suggestion after signing back in. Each action has a stable key. The choice belongs to that action across changes in network counts. It does not identify a supporter or retain the displayed text. Planning, saving for later and dismissing record preferences only. A dismissed suggestion remains accessible for undo. Saving for later does not schedule reminders.

## Access and recovery

The [migration](../../supabase/migrations/20261218051822_network_action_choices.sql) binds each choice to the authenticated learner. It limits direct access to the private table, checks onboarding and compares revisions. Undo restores one prior decision. A conflicting write or uncertain response requires a fresh read before another edit. Account deletion cascades to these preferences.

[Network controls](../../components/network-intelligence/NetworkChoice.tsx) never submit a support request. The existing [application support workflow](../../components/application-workspace/ApplicationSupportRequestPanel.tsx) requires separate review and confirmation. No decision grants permission or verifies a fact.

Apply the migration before enabling the UI. To roll back, remove the control, revoke execution of both functions and retain saved rows for a reviewed forward migration. See [database policy](../DATABASE.md) and [isolated SQL checks](../../tests/unit/network-intelligence/choice-database.test.ts).
