# Playbook workshop and email library

Open Workshops.html in a browser. Select **Use a fictional example** to fill the form. **Undo example** restores your entries, including the private goal. **Preview invitation** opens the email even with empty fields. **Back to editing** returns to the fields. **Send to test inbox** requires complete details and delivers only inside the rehearsal.

Select **Submit your offer** in the test invitation. Enter a fee per workshop or a single honorarium. Submit once. The offer acknowledgement confirms receipt without a price. Return to staff review and approve or decline. Neither decision email contains the price. Confirm completion on the signed booking to generate a single thank-you, independent of payment. No counteroffer route exists. Approval still requires a signed agreement before billing. Test messages are fictional and do not leave the browser or local server.

## Private links across browsers on one machine

From the extracted package in Node 24, run:

    node tests/fixtures/rollout/local-event.mjs Workshops.html

Open the printed private staff URL and choose Community workshops. Send the invitation to the test inbox. Copy only the **Submit your offer** link into a separate browser on that same machine. Keep the staff tab open on the inbox. It checks for the offer about once a second and opens the decision screen. The test server uses one temporary SQLite database, one event, a host staff session and a separate notes-only staff link and a seven-day maximum offer lifetime. After a staff reload restart the server for a new practice session. Stop the process to clear the database. No public service, live authentication, durable records or email provider is enabled here.

## Template registry

Email library shows 35 draft messages including workshop decisions, registration, attendance, agreements, payment notices, learner support, learning, recommendations and review. The supplied SQLite snapshot contains no recipients, credentials or offer data. Templates have stable event keys, versions, audience, mailbox role, checks, subject and copy. The renderer supplies HTML and text. Only the fictional workshop flow is connected. Other entries describe potential triggers. The site logo is unchanged. The generated seal is used only for a sealed-letter notice. It cannot establish confidentiality, authorization or submission by itself.

For production, partnerships must approve policy, link lifetime, wording and authorized recipient source. Platform must replace the loopback bearer session with tenant-scoped staff authorization and durable offers, bind links to approved invitees, define retention, enforce suppression and rate limits, and use a verified HTTPS origin. Mail operations must approve sender and template versions, attach the correct logo inline, recheck permissions at dispatch, deduplicate against provider notices and use the existing mail service with delivery reconciliation. No production template is enabled. Never send localhost links externally.

## Evidence and rollback

The two-browser test in offer-browser.mjs verifies a guest cannot read staff records, the amount stays out of the confirmation, opening the form does not consume it, submitting does, replay fails, and duplicate decisions and expired links are blocked. It also checks exactly three messages (invitation, acknowledgement and decision) for each decided invitation. The earlier event and offline browser tests remain separate. Revert this review commit to remove the rehearsal changes. No hosted database, secret, live template or global logo has changed.

## Account handoff and receipts

Overview, Agreement, Launch checks and Finance share one fictional campus. My queue separates districts. Community workshops groups staff notes by normalized host name for this sample only. Save a note, then use the second local URL to read or append as practice staff B on the same campus or district. That token grants no workshop or event API access. Notes survive switching screens, and on loopback survive refresh until shutdown. Offline notes clear on reload. Real use requires stable tenant and account IDs, authenticated staff identity, current role checks on every read and append, retention policy and durable audit history. Never enter real details here.

The sample credit comes from the campus quote. Enter an actual test amount for every practice receipt or reversal. The rehearsal has no BILL feed. In production, match seller, provider organization, invoice, currency and unique receipt ID. Read back the payment before posting. Record gross against the invoice, separate fees from net cash, reconcile deposits independently and hold mismatches for review. Distinguish provider payments from manual exceptions. Never replay a manual entry as another provider payment.

## Annual correspondence

Select the annual and corrected examples in Email library for attached PDFs. From the repository, run the annual-check.mjs fixture via tsx with an existing output directory. The annual-job.mjs test inbox takes an explicit reporting year and accounting date. Proposed schedule is December 30 after close for year-to-date correspondence, then January 1 after closing December 31 for the complete prior calendar year. Rerun after adjustments. Recheck contact authority and all statement inputs before release. Use confirmed participation and reconciled USD payments less refunds. Keep separate payer accounts separate. Never infer a charitable deduction. Approve the calendar, timezone, delivery channels, correction policy and tax language before enabling any external schedule. The local inbox and PDFs demonstrate generation only.

## District and download checks

Choose a district under My queue. The account ID, audience, workshop, check date, next action, deadline and addressed draft follow the selected fictional account. The assignment can remain the same across districts. Contact suppression hides the draft. Never treat the sample priorities as verified district facts.

Preview opens the document first. Choose Save PDF, Print, Open PDF or Close. Saving requires an explicit click. Open the extracted HTML directly in a browser if your message preview blocks downloads. On a phone, open the PDF and use Share, then Save to Files. A report revision or permission change invalidates the prepared link.
