# Campaign access by active profile

15 December 2026 · Playbook Access Control · [Store and record controls](../../docs/DATABASE.md) · [Returning session](campaign-session-parity.md)

## Decision

The campaign route now requires the exact persisted Brand Partner value used by the database policy. The active mode takes precedence. Only a null mode falls back to the stored role. The schema requires the stored role. Signup can still normalize input. No profile, grant or policy is rewritten.

The earlier route accepted a persisted alias and a padded mixed-case value in a synthetic client without row security. The SQL predicate requires the exact canonical value. The reproduction shows different decisions and does not establish a hosted data disclosure.

## Verification

Run the [campaign matrix](../../tests/unit/brand/campaign-read-parity.test.ts) against the handlers and selected migrations. Check all canonical modes, legacy spellings, empty mode, null fallback, ownership, approval withdrawal and the final read check. The second owner must retain access.

Review the [isolated session](../../tests/acceptance/helpers/assertCampaignPermissions.ts) in Isolated Profile Recovery QA. Only the existing disposable partner changes active mode. The browser and direct database client retain the same identity. Verify denied reads, rejected writes, unchanged drafts and restored access. The other modes here simulate changes to a single approved account. They do not establish approval for other partner resources.

## Release and recovery

Check for noncanonical legacy values before deployment. Handle identity corrections separately through authorized review. Reverting the change restores differing application and database checks. Keep campaign access restricted if the checks disagree.
