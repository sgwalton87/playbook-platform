# Digital Scholar Record signature recovery

Records team · Updated December 23, 2026

Use [the seal panel](../components/playbook-record/SealPanel.tsx) on the Record page to check a supervisor match or ask for a signature. A match lets you review the entry. A sent request means the email service accepted it. Only entries the [seal service](../app/api/record/seal/route.ts) returns as verified with a record digest can appear in the seal form.

If the list fails to refresh, choose **Check signatures**. This reads the current status without sending another email. If the request itself could not be confirmed, check its status before trying again. A signature on file can no longer qualify if the underlying entry has changed.

[Recovery tests](../tests/unit/application-workspace/dsr-recovery.test.tsx) use synthetic responses. They do not establish delivery, recipient identity or official seal issuance.
