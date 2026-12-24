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
