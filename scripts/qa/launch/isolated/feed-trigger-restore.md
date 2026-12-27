# Feed authority restore regression

On the af3f4fab QA base the five-field row comparison expanded into a nested
OR. A native PostgreSQL 17.12 custom dump and restore with 18.4 clients
flattened that expression. The existing ownership collector on a minimal
synthetic schema returned the following SHA-256 values.

| Fixture | Source | Restored |
| --- | --- | --- |
| Original | 908219d890a15a4831e4974cf8417bff4402f2941b0722c18b3dfc07a488e31b | 1d499bb5a1bba752faa93ade5868949b3797986badc9d503901a37cbab4ff63f |
| With 20261226235500 | 1d499bb5a1bba752faa93ade5868949b3797986badc9d503901a37cbab4ff63f | 1d499bb5a1bba752faa93ade5868949b3797986badc9d503901a37cbab4ff63f |

The sole original difference was the trigger with hashed catalog key
`c0bc1537ce08ae813687b9403015cbd042f79ae845b1bb802cdb27187280bab1`.
The new migration spells out each null-safe comparison. No collector
normalization, permission change or data update was required.

Run `bash scripts/qa/launch/isolated/feed-trigger-restore.sh` as a non-root
user with PostgreSQL tools on PATH. The test uses a temporary socket-only
cluster and compares the two digests directly. All 15 transitions passed on
each side including no-op, withdrawal history and actor isolation checks.
The local fixture does not establish the full cause of
[hosted failure 52044070453](https://github.com/sgwalton87/playbook-platform/actions/runs/52044070453/job/160919397650).
Full hosted fresh and legacy verification remain pending.
