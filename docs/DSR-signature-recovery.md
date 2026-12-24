# Digital Scholar Record signature recovery

Records team · Updated December 23, 2026

Use [the seal panel](../components/playbook-record/SealPanel.tsx) on the Record page to check a supervisor match or ask for a signature. A match lets you review the entry. A sent request means the email service accepted it. Only entries the [seal service](../app/api/record/seal/route.ts) returns as verified with a record digest can appear in the seal form.

If the list fails to refresh, choose **Check signatures**. This reads the current status without sending another email. If the request itself could not be confirmed, check its status before trying again. A signature on file can no longer qualify if the underlying entry has changed.

[Recovery tests](../tests/unit/application-workspace/dsr-recovery.test.tsx) use synthetic responses. They do not establish delivery, recipient identity or official seal issuance.

## Supervisor decisions

Use the link in the invitation to [review the entry](../app/record/verify/page.tsx). Changing invitations clears the previous review. Submitting requires an explicit decision, the name shown on screen and consent. A recorded decision can be a confirmation, correction request or decline. It does not itself issue a sealed record.

If the service does not acknowledge the decision, check with the scholar before signing again. The page does not automatically resubmit. [Supervisor tests](../tests/unit/application-workspace/dsr-supervisor.test.tsx) exercise these states with simulated responses.

[Route tests](../tests/unit/application-workspace/dsr-supervisor-route.test.tsx) connect the form to the decision handler and use synthetic accounts and a simulated store. They cover all three decisions and a rejected write.

Leaving the review page, hiding the tab, restoring it from browser history or switching accounts clears the displayed entry, typed name and consent. Choose **Review entry** to check access again. A late response cannot populate a new review, even with the same invitation. If you left during submission, check the outcome with the scholar before signing again. Leaving cannot cancel a decision already received by the service.

On the scholar’s side, checking signatures clears old seal selections and form consent immediately. Returning from another app or browser history requires a fresh status check. Use **Check signatures** first if you left while asking for a signature. This cannot recall a request already sent.
