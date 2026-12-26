# Starting Five and Ask Playbook recovery

Updated December 26, 2026 · Role UX and Guidance

The public role dashboard shows five previews. A tap saves only the role’s preview position for this browser session. Reopening the panel must preserve the selection. Switching roles resets the visible tip and uses the destination role’s own position. Exploring a step never grants completion.

Ask Playbook distinguishes dashboard tasks, support invitations and opportunities. Only a learner with Support Network in the current navigation gets its direct link. Transition Youth retains the existing dashboard route. A pending invitation grants no access. Questions about a DSR review case open verification help without submitting anything. A support case cannot issue a seal.

## Isolated evidence on QA parent c0c4234832b95a0cba66a7f794c7f1d1f21ee119

- The new guidance suite initially had 31 failures. The resume suite initially had 17 failures. The Home interaction test exposed an ambiguous locator and then a stale input handle. It now finds the named link and reacquires the input after account checks.
- Final isolated Vitest run passed 194 tests in five files, with no skips. This includes five step titles, action destinations and tips for each of 15 public roles, plus guidance boundaries for Founder and Admin. Mocked identity and JSDOM only. No saved credit, destination outcomes or live permissions tested.
- The source subset passed ESLint and TypeScript. Test log SHA-256 `e840604baec640c6e20c870193276e97930c7263986f4c9f13cae87f748170e2`.
- HOLD. The isolated /home build with a fixture layout stopped on the cached Next.js 16.4.2 security warning. The repository declares 16.4.6. The complete repository build was not run. Failure log SHA-256 `b11aed9f3564c3ae713509a72a8d1fc0694f29585759a0cf0380586345018491`. Chromium was unavailable and the separate browser could not reach the loopback fixture. No visual result.
- Before integration, check the latest branch and claims, apply the exact diff in an isolated full checkout with locked dependencies, run lint, type checks, tests and build, and inspect 320, 390, 430 px and desktop layouts. No T03 dispatch, connected acceptance or release.

[Guidance tests](../tests/unit/home/role-guidance-recovery.test.tsx) · [Restoration tests](../tests/unit/tutorial/role-journey-resume.test.tsx) · [Design system](UI_DESIGN_SYSTEM.md)

## Same-page actions

The [application shell](../components/shell/UnifiedAppShell.tsx) shows the tour above its guarded dashboard. Twelve of the 75 actions have the current dashboard as their destination across 11 roles, including two Coach steps. These now collapse the tour and focus a return button. Returning restores the selected step and its action focus. The other 63 actions retain their links.

All 21 distinct destination page sources were located on the parent draft. This does not certify content, permission checks or task completion. For example, the Coach workspace still needs independent evidence that a development plan can be saved.

The same-page regression failed for 11 roles before correction. The updated five-file run passed 194 tests, ESLint and TypeScript in the isolated subset. These replace the previous totals and are not additive. Final test log SHA-256 `38df0bd120b24771b306a60e73af6597c53259bf794e4afa92539f1bd72adfa8`. The build stop and visual HOLD remain in effect.

## Coach tips and keyboard focus

On QA parent a3b2682e, hiding guidance removed the focused control. Moving to the first or last play could also leave focus on the page body. The [regression cases](../tests/unit/tutorial/role-journey-resume.test.tsx) recorded 16 failures and 18 passes before the change.

One button now hides and reopens the current tip. It exposes the expanded state, retains focus, and never writes progress. Explicit previous and next controls move focus to the updated heading. Restoring a session leaves focus alone.

Run `npm test -- tests/unit/tutorial/role-journey-resume.test.tsx tests/unit/home/role-guidance-recovery.test.tsx --maxWorkers=1` with synthetic configuration. The local DOM simulation passed 67 of 67 checks across two files, including all five tips for each of 15 public roles and both boundaries for Scholar. These results overlap prior runs. They do not establish task completion, device behavior or hosted readiness.

| Local log | SHA-256 |
| --- | --- |
| Before, resume file only | `0d432ee2752e1db1cdde7cb6c3b071944bc303ce1180762860d790eb582fd82f` |
| After, both files | `a9b1b6600ac1ee69a5e62dd9c35a9d5e0fa75ab4009bcaf1c9f341dd957a5f12` |

## Dashboard tour recovery

On QA parent 83688fd2, the [dashboard tour](../components/tutorial/FirstLoginTour.tsx) could remain on Loading or Saving indefinitely. All ten [recovery cases](../tests/unit/tutorial/tour-recovery.test.tsx) failed before the fix. The client now applies the existing 120-second setup limit to the response and its body. It cancels on unmount and rejects missing or malformed identity, duplicate markers and markers outside the returned role. After an uncertain write, “Reload my tour” requests the current server snapshot without repeating the update. A timeout cannot establish whether the write committed.

Run `npm test -- tests/unit/tutorial/tutorial.test.tsx tests/unit/tutorial/tour-recovery.test.tsx --maxWorkers=1`. The isolated run passed 30/30 with simulated requests and storage. The existing tests exercised real GET and PATCH handlers against a fake database for all 15 public roles. The 21 linked page sources were present for existence checks only. No hosted account, real database or browser was used. The first lint pass flagged synchronous state handling in the effect. The correction keeps the saving state in the checkbox handler and handles the response asynchronously.

| Local log | SHA-256 |
| --- | --- |
| Before, recovery cases | `bf94427e87519ca3930be63708dbf3f2c9b875e0de03d7347de0653b693f0bc0` |
| After, both files | `0b0ebed064b287d5b77b40456ed67b14dab89b287de3cf924c88b3ef8971136d` |
