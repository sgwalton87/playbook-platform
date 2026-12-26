# Starting Five and Ask Playbook recovery

Updated December 25, 2026 · Role UX and Guidance

The public role dashboard shows five previews. A tap saves only the role’s preview position for this browser session. Reopening the panel must preserve the selection. Switching roles resets the visible tip and uses the destination role’s own position. Exploring a step never grants completion.

Ask Playbook distinguishes dashboard tasks, support invitations and opportunities. Only a learner with Support Network in the current navigation gets its direct link. Transition Youth retains the existing dashboard route. A pending invitation grants no access. Questions about a DSR review case open verification help without submitting anything. A support case cannot issue a seal.

## Isolated evidence on QA parent c0c4234832b95a0cba66a7f794c7f1d1f21ee119

- The new guidance suite initially had 31 failures. The resume suite initially had 17 failures. The Home interaction test exposed an ambiguous locator and then a stale input handle. It now finds the named link and reacquires the input after account checks.
- Final isolated Vitest run passed 194 tests in five files, with no skips. This includes five step titles, action destinations and tips for each of 15 public roles, plus guidance boundaries for Founder and Admin. Mocked identity and JSDOM only. No saved credit, destination outcomes or live permissions tested.
- The source subset passed ESLint and TypeScript. Test log SHA-256 `e840604baec640c6e20c870193276e97930c7263986f4c9f13cae87f748170e2`.
- HOLD. The isolated /home build with a fixture layout stopped on the cached Next.js 16.4.2 security warning. The repository declares 16.4.6. The complete repository build was not run. Failure log SHA-256 `b11aed9f3564c3ae713509a72a8d1fc0694f29585759a0cf0380586345018491`. Chromium was unavailable and the separate browser could not reach the loopback fixture. No visual result.
- Before integration, check the latest branch and claims, apply the exact diff in an isolated full checkout with locked dependencies, run lint, type checks, tests and build, and inspect 320, 390, 430 px and desktop layouts. No T03 dispatch, connected acceptance or release.

[Guidance tests](../tests/unit/home/role-guidance-recovery.test.tsx) · [Restoration tests](../tests/unit/tutorial/role-journey-resume.test.tsx) · [Design system](UI_DESIGN_SYSTEM.md)
