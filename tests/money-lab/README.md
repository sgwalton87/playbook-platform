# Money Lab facilitator rehearsal

Local only. Install the repository dependencies, including Playwright, esbuild and Chromium. Set CHROMIUM to the browser executable if it is outside /usr/bin/chromium. From the repository root run

    (cd tests/money-lab && node package.mjs && node checks.mjs && node proof.mjs /tmp/workshop-proof)
    node tests/money-lab/rooms.mjs
    node tests/money-lab/run.mjs /tmp/workshop-proof

The SQL test uses disposable PGlite. The final command runs real Next routes with fictional signed-in cookies and a loopback storage double. It uses the production enrollment and game code. No hosted database or real accounts are used. Production operation requires the approvals in [the release plan](../../docs/releases/money-lab.md). Source files live in lib/money-lab.

Open generated offline.html in a browser for single-device practice. Start workshop, then open the Lesson run sheet. Use Next activity to pace the room. Player roles are simulations on the same device. The demo stores fictional practice in local browser storage when available. Use Reset both demos to clear it. Do not use for real participant information or competitive grading.

* Team Quiz — Comets choose a category and value aloud. Select that tile and grade the choosing team directly, or open buzzers before grading. On one computer select the first team to signal. In the multi-browser test the server locks the first valid buzz. Ask for a response as a question. Correct adds points and gives that team the next pick. Incorrect deducts the tile value and gives the other team the next pick. Both decisions reveal the answer. Return to the board after the reveal. Adjust in 100-point increments if needed.
* Bingo — call a clue and switch to a player to mark the matching term. Use Call Bingo after five in a line. Return to Host and ask for an explanation before confirming. Print the first 60 card pages for participants. Keep the remaining key and lesson pages with the host.
* Display mode hides facilitator controls. Exit to make changes. This is a single-screen view. Pause to reset games or close a room. Use Solo practice when the group is unavailable.
* Open cash.html independently for provider links. Never project an account page. Only the generic CalKIDS start page is encoded. Verify dates and QR destination before distributing.

Offline practice files include the answer key. In a signed-in workshop the server limits the key to the host and releases only the graded answer to learners. Do not use as an assessment. Do not copy the test cookie adapter into the production app.

## Student practice and facilitator controls

Open solo.html for a single learner, starting with Savings. This file needs no login and has no shared game. Open offline.html for the workshop rehearsal. Choose an Activity, use Facilitator tools for the display and print views, and use Offline rehearsal to switch simulated seats. Participation counts unique seats per activity across the session. Switching to a player records a join. Counts do not indicate current presence or learning gains. Physical cards do not update counts.

Each called term has an optional Teach this clue button. Students see a lesson after marking a matching term. Audio starts only on request. The written example, prompt and suggested response also work without sound. The thirty-second track ends with quiet thinking time. Replay from Review called clues or Replay lessons. The single-device demo and synthetic server never send learner inputs to a voice service.

The 24 original scripts and reflection answers are in teaching.mjs, indexed in the same order as terms in content.mjs. Recordings in audio/ were synthesized locally using Kokoro v1.0 af_heart at speed 0.96, then paced and normalized with FFmpeg. Changes to the terms or scripts require a matching audio and educator review. Public use still requires rights, curriculum and accessibility review.
