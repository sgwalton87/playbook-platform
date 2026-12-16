# Operations and Life Lab rehearsal

Use fictional inputs only. Operations.html opens the Overview. Life-Lab.html and Workshops.html start at the updated sections. Download and open in a browser that runs local scripts. These files simulate staff and student roles together. Never send a rehearsal file to a real participant. Each HTML session starts fresh. The student-facing PDF changes in the separate Scholar Record PR are designed for the authenticated /record page.

## What to verify

- My queue lets a territory lead undo a simulated opt-out. The prior next step returns and both actions stay in the session history. Imported suppression remains. Live outreach would require documented replacement consent.
- Community workshops includes a live letter, required-field feedback and a fictional example. Preview invitation switches to the partner form with the full letter visible. Both messages remain unsent.
- Launch checks uses the current practice agreement, PO, invoice and administrator confirmation. Switch between signed and prepayment scenarios. Other controls are preset, with no real access grant.
- Life Lab accepts two editable education or work paths. An example course passes through the Scholar-to-Compass projection and goal rules. Apply a suggestion explicitly. No live profile lookup occurs. Income is monthly after taxes. The five-year chart deducts training expenses net of grants once, applies the surprise once, and sets aside the entire monthly plan including savings. No investment growth, loan interest or raises. The trial estimates have no bearing on student eligibility.
- Reports reads a synthetic pilot roster and activity log. Changing a record or attachment pauses downloads. A separate simulated reviewer action stamps the exact revision and UTC time, restoring aggregate display and PDF access. A pending correction also hides counts in Staff help. No release to a funder. Files are held in browser memory only, one per revision, up to 5 MB. An upload never fills in missing attendance or completion. Never upload real student files or unredacted attendance.
- Staff help shows an approved project fact, reporting cutoff and reviewed total. The separate visit history uses the Events roster and its consent flag. An event registration, check-in and outcome are distinct. No contact information is collected. Withdrawing consent disables follow-up and reopens roster review. No message is sent.

## Separate guest and host browser test

From the extracted review folder, with Node 22 or newer, run:

    node local-event.mjs Operations.html

Open the printed private host URL on that computer and select Events. Choose a guest and open the individual link in another browser on the same machine. The link only permits that guest to register, check in and withdraw follow-up consent. Each test link is a bearer capability. Do not share the facilitator URL. This loopback demonstration does not support external phones. Stop the process to discard the roster. Browser previews use fictional guest labels and role simulations, not identity verification.

## Remaining release decisions

- Program lead owns real course and cost sources. First change in life.mjs would supply only approved, learner-scoped course and goal fields with provenance.
- Operations owns event retention, sign-in duration, approved follow-up purposes and who may contact participants. Replace local-event.mjs with authenticated, tenant-scoped roster storage and expiring event links before any real registration.
- Compliance owns evidence handling. Replace the preview file input with restricted storage, file scanning, retention and deletion controls. Bind review to a signed-in independent operator, server timestamp, immutable revision and evidence digest before release. No passwords belong in the report.
- Finance and the authorized signer must check the release version independently. The initial pilot sample uses simulated signoffs only.

## Reproduce from tests/fixtures/rollout

    LIFE_REHEARSAL=enabled node run.mjs /tmp/operations
    node event-browser.mjs /tmp/operations
    node --experimental-strip-types checks.mjs

From repository root, use npm test -- tests/fixtures/rollout tests/unit/application-workspace. Browser checks require local Chromium and repository dependencies. Rollback by closing the rehearsal, stopping the test server and reverting this fixture commit. No cloud resources, database writes or secret access are involved.
