# Save and pause in Start Here

Identity engineering · December 24, 2026 · T04, T05, T18

[Start Here](../app/start/page.tsx) saves the current step and answers before showing a paused screen. Resume setup reloads the authenticated pathway from the server. A failed save leaves the form available for retry. A late reply cannot reopen a closed session. The draft write does not submit a safety choice, activate a profile, invite anyone or advance the step.

Activities must be added explicitly. The page blocks step changes and pausing while an entry is being composed. Clear the entry fields to discard it. A photo upload must settle before navigating.

[Regression tests](../tests/unit/onboarding/role-endpoint-resume.test.tsx) use fictional identities, mocked storage and an isolated DOM. Run the file with Vitest. Initial checks found the absent pause action and loss of unfinished activity details. After repair 53/53 passed, including 15 role contexts, failed writes, queue ordering, session loss and safety choice boundaries.

Local log SHA-256 fingerprints
- Missing pause action `46a780dca7065a611f9992a7b405f77885c8e03a5859c37cc35d9956ad75ea6f`
- Unfinished entry `14b87ad4d107c794c16ae3cbb6be175f1bd35f15e1467c890e079234cc679835`
- Suite `0135a3ebbfab3f0c3bdff09786a7c07fcb6638f3f82b71256f5f606dc28f1eb8`

The browser launcher could not find the Chromium binary. No mobile layout result. Hosted cross-session durability, role authorization, isolation and independent acceptance remain open.

## Autosave during an undo

A write already queued can overwrite the last confirmed value. Returning to that value while the write is in flight now enqueues a corrective save. An obsolete reply cannot mark a newer draft saved. The [catalog](../lib/platform/capabilityCatalog.ts) explains how to pause and when activity details enter the saved draft.

Two focused checks initially failed. The expanded suite passed 55/55, including the original 53 checks. TypeScript passed in the isolated subset. ESLint returned one existing profile logo warning. A local webpack build compiled /start, /home and /profile/role with an isolated layout, loopback-only configuration and cached Next 16.4.2. This omits the full repository and its locked Next 16.4.6 environment.

- Initial regressions `e7f0fa50fd771c0cadbd805b31b6541d442be52ad2bc35d187fc1422b4a4e168`
- Expanded suite `e9bb610fd721ed8a730bfb3426798d74e1f7c50b4ff6d9c5af76eb69804abee9`
- Isolated build `3f8edc61b136fb1ef70152ec6097cb5c3576ef11dbecc11a94a5bf8ac1183e5d`

## December 24 · visible progress after resume

The horizontal step list keeps its current item visible when a saved screen opens or the width changes. The list scrolls independently to avoid moving page focus. No completion or skip rules change.

Run `node scripts/qa/launch/isolated/start-step-visibility.mjs` from the repository root with Chrome installed. It renders the real Start screen with synthetic identity and storage. The first 320px check found 50 hidden current steps out of 69. With the fix, all 69 steps across 15 roles showed the current item at 320, 390 and 1280 CSS pixels. No measured controls exceeded the viewport. The fixture omits the application shell and real images. Native devices, hosted sessions, assistive technology and connected outcomes require separate proof.

- Initial failure log SHA-256 `db426359ff17e548df9d38ff66be7c4a2f0c407c8f47247df6deac1a752937b8`
- Three-width result SHA-256 `66d595054961b3f020b03312d4ef25ea5879fc6cc735f87ae00bbc5916645bdd`
- Separate opt-in Compass browser and disposable database test on 1f871fe5 passed after the default suite skipped it. Log SHA-256 `537ef16837f61d684b05493f59a0e2bd23049d12ac3bcf46f4a5453bf15dc2df`.

## Returning to setup after an interruption

Identity engineering · December 26, 2026 · T04, T05, T18

[Login](../app/login/page.tsx) sends only the chosen role to [Check Email](../app/check-email/page.tsx) after signup. The page ignores addresses in old links. An expired link or **Need a new verification link?** opens a blank form. Enter the signup address and complete the security check before requesting a new link. A request does not establish delivery, verify ownership or grant a role. If the response takes over two minutes, check the inbox before trying again. Every attempt requires a fresh challenge after a one-minute wait. The page never resends automatically.

Start Here waits up to two minutes for identity and saved progress together. **Try loading again** repeats those reads only. Changing accounts ends the current attempt and returns to sign-in. Late results cannot replace a newer draft. No saved agreement or completion is inferred.

[Handoff cases](../tests/unit/auth/verification-handoff.test.tsx) and [loading cases](../tests/unit/onboarding/start-account-loading.test.tsx) use fictional data in a simulated DOM with mocked external calls. Browser navigation, hosted delivery, live challenge behavior and connected role access remain unverified.

### Local QA evidence on the 741679a8 base

The Start Here tests first recorded 19 failures in 21 cases. The initial email handoff run failed 24 cases. Four countdown cases remained after the first change. A separate returning-applicant case failed before the Login link and catalog guidance were added. The first combined run passed 186 of 187. The athlete case still expected the old activation error. It now checks saved answers, the read-only status action, no repeat activation and restoration after reload.

The final local subset passed 187 tests in 11 files. TypeScript and the diff check passed. ESLint reported one existing image warning in BrandPartnerLogoControl. The simulated DOM does not implement document navigation. The cached Next.js 16.4.2 build stop remains in effect. The locked 16.4.6 build, browser checks, hosted proof and independent review are outstanding.

```sh
npm test -- tests/unit/auth/verification-handoff.test.tsx tests/unit/auth/email-verification.test.ts tests/unit/auth/login.test.ts tests/unit/login/login-layout.test.ts tests/unit/auth/callback-role.test.ts tests/unit/auth/session-signin.test.tsx tests/unit/onboarding/start-account-loading.test.tsx tests/unit/onboarding/role-endpoint-resume.test.tsx tests/unit/onboarding/start-client-cutover.test.ts tests/unit/onboarding/sport-onboarding-client.test.tsx tests/unit/onboarding/start-safety-recovery.test.tsx --maxWorkers=1
```

Local log fingerprints (SHA-256)

```text
05322a6e1e7e3a61d6dc34117e14c9d3f80efecd26dc1827bf4bdef994177af9  start-load-red.log
7c211f8a337ec4442b53acb290c664ffad9d6ee76ff2f5d3b48733f99708427b  email-handoff-red.log
296f9851bcffc392a3c37fb06d8ae59476705c9431613deefb1d061f04d58f80  email-handoff-green.log
cfe020515729e94c9ee926657f030c1a73694d2c75c9202f0ec5d1f0d92eafad  return-login-red.log
f11102ff6b382574ac523d2f352dcef10e61fd067d32257bdef9905f69e6eb58  entry-regression.log
f059328459e3823116115a61eef3ca41b244ce59d54628d8536e4527949aa42d  entry-final.log
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  entry-types.log
3ca7fc09a32981cd18f2dc5e01b15583bbe968129d98a4bc0e86b3435ac4b318  entry-lint.log
```

## Requesting a password reset link

Identity engineering · December 26, 2026 · T04

[Forgot your password?](../app/reset-password/page.tsx) keeps the address fixed while waiting for a response. After two minutes with no confirmation, check your inbox and spam folder. Open the newest link in the same browser. To request another link, complete a fresh security check. A late response cannot unlock another request or replace its result. This limit applies only to requesting a link. The verified recovery window, password update and local sign-out rules are unchanged.

[Request regression cases](../tests/unit/auth/recovery-retry.test.tsx) use a simulated provider. Both new cases failed before the change at the editable address check. The final local suite passed 45 cases across five files, including late success and failure during a later request. No real message, password change or hosted proof.

```sh
npm test -- tests/unit/auth/recovery-retry.test.tsx tests/unit/auth/recovery-window.test.tsx tests/unit/auth/recovery-cleanup.test.tsx tests/unit/auth/password-reset.test.ts tests/unit/auth/auth-captcha-boundary.test.ts --maxWorkers=1
```

Local SHA-256 fingerprints

```text
4f0e35c711b4971022aab9b3583137a9c6cdf1e0dae494f0f8a0813d391cb29d  reset-request-red.log
55f8b87c9deb86d2a449ece875b4f12ad79355e2dc03e60a399e72c4e35c1edd  reset-request-combined.log
```
