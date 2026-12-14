# Community Partner document corrections

On My Profile, save any changes first, then choose **Open verification documents**. On Community Partner OS, choose a supporting document in **Upload verification documents**. Upload starts on selection. Use a new letter on organization letterhead, registration evidence or another official organization document. PDF, PNG, JPEG and WebP are accepted up to 5 MB each. Never include student records.

After a rejection, wait for the private upload receipt, then select **Submit for another review**. Confirm the pending status after reload. The original organization information is shown below the form. The correction sends the existing application back to the administrator queue without replaying an earlier email notification. Reviewers retain prior decisions in verification_review_events.

The database requires an onboarded Community Partner, a current owner and revision, a rejected request without any approvals, and a fresh matching private object. It changes both statuses only to pending. An unrelated account, stale revision, old file or previous approval cannot reopen the request. No student relationship is granted.

Apply the migration before publishing the UI. Roll back by restoring the prior app and revoking authenticated execute on both resubmit_community_documents(uuid,timestamptz) functions. Preserve uploaded files and submitted requests. No user records need to be reset.

The isolated profile recovery workflow uses a synthetic rejection and a disposable PDF at a 390 px viewport. No real organization documents or email notifications are needed.
