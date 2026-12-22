# Inactivity timing across tabs

Playbook OS Engineering · December 21, 2026

The [session guard](../../components/auth/SessionGuard.tsx) checks activity against the existing five-minute deadline. A delayed event recorded before that deadline can extend it. An event at or beyond it cannot renew that tab. A future activity timestamp after a clock rollback fails closed through the existing sign-out path. This may require signing in again after correcting a device clock.

Run [the lock tests](../../tests/unit/auth/session-lock.test.tsx) with the recovery-window and sessionTimeout suites. This browser check is separate from provider enforcement. Verify real session expiry and recovery only with a participating owner of a non-admin account. Keep recovery links, emails, tokens and passwords out of logs. Restore the prior release if sign-in regresses.
