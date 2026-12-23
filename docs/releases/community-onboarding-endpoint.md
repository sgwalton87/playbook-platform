# Community Partner onboarding endpoint

**Purpose** · Keep the public completion request aligned with the role contract.
**Owner** · Identity engineering
**Updated** · December 23, 2026

Community Partner profiles keep the stored role `other`. Start submits the final answers through the [onboarding helper](../../lib/onboarding/engine.ts) to `/api/pbos/onboarding/community-partner`. The [static route](../../app/api/pbos/onboarding/community-partner/route.ts) delegates to the existing authenticated dispatcher. Completion leaves partner authority pending. A mismatched dashboard response must keep the person on Start with their saved answers. No change to profile storage, legacy route handling, permissions or automatic activation is required.

The [component test](../../tests/unit/onboarding/role-endpoint-resume.test.tsx) simulates a failed destination check, reload and recovery for Community Partner and Transition-Aged Youth. It uses in-memory responses only. The [signup test](../../tests/acceptance/role-signup-email-verification.spec.ts) uses the independent completion registry for the expected request and the cross-role checks.

For T04 and T05, verify the actual request, role destination, consent history and denied operations on the reviewed isolated build. The component test does not establish persistence across devices or eligibility to view scholar information.
