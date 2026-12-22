# Private letter and scholarship controls

Playbook Engineering · December 21, 2026

## Purpose

Exercise database authority before connecting the [recommender portal](../../app/recommenders/page.tsx) or [scholarship finder](../../app/scholarships/page.tsx). All new tables and functions deny runtime access. Only the [disposable test](../../supabase/tests/private_scholar_lifecycle.sql) temporarily grants function execution, then rolls back fixtures and permissions.

## Review boundaries

* M17 and M31 use a mentor relationship and an account-bound invitation. Only a current credential ID can be shared. Removing it clears the assisted draft. A block or inactive relationship prevents reads while in effect.
* M32 supports explicit decisions, a reminder eligibility flag, plain text input, drafts and a single receipt. No mail, binary storage or attachment scanning.
* M33 retains a sealed submission and action history after withdrawal. Only a privileged database operator can inspect that audit. No purge schedule or legal retention decision. Previously exported copies cannot be recalled.
* M34 derives one disclosed template from a current credential. A person must submit separately. No model, arbitrary generated claims or automated submission. Manual letters are private author text.
* M25 stores a single safety flag per Scholar and listing, separate from self-reported outcomes. No moderation, automated sponsor verdict or verified award claim.

## Release limits

Requires the credential visibility schema and existing profile and block policies. Reconcile the older #287 artifact design before wiring routes. Never copy private text into the legacy Scholar-managed request. Require separate privacy, consent, retention and delivery review before runtime activation. Finance remains disabled.
