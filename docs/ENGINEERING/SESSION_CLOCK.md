# Inactivity timing across tabs

Playbook OS Engineering · December 26, 2026

The [session guard](../../components/auth/SessionGuard.tsx) checks activity against the existing five-minute deadline. A delayed event recorded before that deadline can extend it. An event at or beyond it cannot renew that tab. A future activity timestamp after a clock rollback fails closed through the existing sign-out path. This may require signing in again after correcting a device clock.

When a private page returns from history, the guard checks the idle deadline again after confirming the viewer and before showing the draft. The check covers returns without a focus event and time spent waiting for identity verification. If the sign-out request stalls, the locked screen offers a reload after 15 seconds even if the provider has already sent a sign-out event.

Run [the return tests](../../tests/unit/auth/session-return.test.tsx) and [the lock tests](../../tests/unit/auth/session-lock.test.tsx) with the recovery-window and sessionTimeout suites. This browser check is separate from provider enforcement. Verify real session expiry and recovery only with a participating owner of a non-admin account. Keep recovery links, emails, tokens and passwords out of logs. Restore the prior release if sign-in regresses.
