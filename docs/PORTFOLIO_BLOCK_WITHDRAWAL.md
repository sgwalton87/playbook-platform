# Portfolio links after an account block

Playbook Engineering · 16 December 2026

The [portfolio resolver change](../supabase/migrations/20261216212200_portfolio_block_withdrawal.sql) checks the existing two-way account block before reading a media kit. A blocked signed-in viewer gets no result on the next lookup, even with an old link. Unblocking cannot restore an expired or revoked link.

These media kits are bearer links. Anyone with an active link can still open it while signed out. Revoke the link to withdraw it for everyone. A block cannot recall downloaded content. This change adds no résumé or Record access.

Run the [database regression](../tests/unit/portfolio-sharing/portfolio-block-withdrawal.test.ts) and verify with two synthetic accounts and a signed-out visitor. If the resolver has drifted, stop and review its definition. Preserve the denial in any corrective migration.
