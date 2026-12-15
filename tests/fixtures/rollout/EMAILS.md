# Playbook workshop and email library

Open Workshops.html in a browser. Select **Use a fictional example** to fill the form. **Undo example** restores your entries, including the private goal. **Preview invitation** opens the email even with empty fields. **Back to editing** returns to the fields. **Send to test inbox** requires complete details and delivers only inside the rehearsal.

Select **Submit your offer** in the test invitation. Enter a fee per workshop or a single honorarium. Submit once. The confirmation omits the amount and no receipt email is generated. Return to staff review and approve or decline. The decision email alone includes the proposed amount. No counteroffer route exists. Approval still requires a signed agreement before billing. Test messages are fictional and do not leave the browser or local server.

## Private links across browsers on one machine

From the extracted package in Node 24, run:

    node tests/fixtures/rollout/local-event.mjs Workshops.html

Open the printed private staff URL and choose Community workshops. Send the invitation to the test inbox. Copy only the **Submit your offer** link into a separate browser on that same machine. Keep the staff tab open on the inbox. It checks for the offer about once a second and opens the decision screen. The test server uses one temporary SQLite database, one event, a single staff session and a seven-day maximum offer lifetime. After a staff reload restart the server for a new practice session. Stop the process to clear the database. No public service, live authentication, durable records or email provider is enabled here.

## Template registry

Email library shows 30 draft messages including workshop decisions, registration, attendance, agreements, payment notices, learner support, learning, recommendations and review. The supplied SQLite snapshot contains no recipients, credentials or offer data. Templates have stable event keys, versions, audience, mailbox role, checks, subject and copy. The renderer supplies HTML and text. Only the fictional workshop flow is connected. Other entries describe potential triggers. The site logo is unchanged. The generated seal is used only for a sealed-letter notice. It cannot establish confidentiality, authorization or submission by itself.

For production, partnerships must approve policy, link lifetime, wording and authorized recipient source. Platform must replace the loopback bearer session with tenant-scoped staff authorization and durable offers, bind links to approved invitees, define retention, enforce suppression and rate limits, and use a verified HTTPS origin. Mail operations must approve sender and template versions, attach the correct logo inline, recheck permissions at dispatch, deduplicate against provider notices and use the existing mail service with delivery reconciliation. No production template is enabled. Never send localhost links externally.

## Evidence and rollback

The two-browser test in offer-browser.mjs verifies a guest cannot read staff records, the amount stays out of the confirmation, opening the form does not consume it, submitting does, replay fails, and duplicate decisions and expired links are blocked. It also checks exactly two messages for each decided invitation. The earlier event and offline browser tests remain separate. Revert this review commit to remove the rehearsal changes. No hosted database, secret, live template or global logo has changed.
