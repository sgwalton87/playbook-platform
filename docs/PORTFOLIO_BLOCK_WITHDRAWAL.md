# Portfolio links after an account block

Playbook Engineering · 20 December 2026

The [portfolio resolver change](../supabase/migrations/20261216212200_portfolio_block_withdrawal.sql) checks the existing two-way account block before reading a media kit. A blocked signed-in viewer gets no result on the next lookup, even with an old link. Unblocking cannot restore an expired or revoked link.

These media kits are bearer links. Anyone with an active link can still open it while signed out. Revoke the link to withdraw it for everyone. A block cannot recall downloaded content. This change adds no résumé or Record access.

Run the [database regression](../tests/unit/portfolio-sharing/portfolio-block-withdrawal.test.ts) and verify with two synthetic accounts and a signed-out visitor. If the resolver has drifted, stop and review its definition. Preserve the denial in any corrective migration.

The [media kit workspace](../app/recruiting/nil/media-kit/page.tsx) explains who can use a link before creation and copying. During revocation it hides that link’s copy and preview actions. A missing acknowledgment leaves the result unconfirmed and directs the owner to reload. A successful revocation stays visible even if the list refresh fails or returns an older active row.

See the [owner tests](../tests/unit/portfolio-sharing/owner-revocation.test.tsx) and the [disposable historical share rehearsal](https://github.com/sgwalton87/playbook-platform/actions/runs/50701578449). These checks do not establish hosted enforcement.
