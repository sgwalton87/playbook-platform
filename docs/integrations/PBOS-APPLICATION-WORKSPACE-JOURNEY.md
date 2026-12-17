# Opportunity-to-Application Journey

This journey replaces the demonstration-only application workspace with an authenticated Scholar workflow. A Scholar starts from an opportunity, receives a durable task checklist, tracks a deadline and readiness, uploads private application documents, changes task state, and records submission status. Every record is owner-scoped by Supabase RLS and survives process restart.

If the initial workspace list cannot be read, the page offers a read-only retry. A successful empty list opens the opportunity form. A failed list request does not imply that the learner has no applications.

First creation writes the workspace and its checklist in one database transaction. Matching retries reuse the Scholar's request key and existing workspace without resetting task progress. Reusing the key with different opportunity or task details fails. A delivered workspace returns the stored receipt. A pending workspace can retry the existing signed PBOS delivery with the same request key. A legacy partial workspace with an incomplete checklist fails the comparison and requires explicit repair.

PBOS v1 receives server-signed creation and progress lifecycle events. The application cannot self-authorize: the server requires the protected PBOS application-journey approval and connector credentials. Browser input never selects the record owner. Private documents are constrained by type and size and stored in an owner-prefixed private bucket.

Completion requires independent validation of typecheck, tests, production build, owner-isolation security, keyboard and screen-reader behavior, error/retry states, the exact pull-request revision, and human certification. Creating source files or opening a pull request is implementation evidence—not completion.
