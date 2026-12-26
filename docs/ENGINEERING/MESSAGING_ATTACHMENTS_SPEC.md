# Messaging Attachments Specification

## Purpose

Certify and harden the existing shared Playbook Messaging attachment capability across support, Network, and group conversations.

## Canonical ownership

- `pbos_message_attachments` is the canonical attachment metadata record.
- `pbos_messages` remains the canonical sent-message record.
- `pbos-message-attachments` is the single private Storage bucket for Messaging attachments.
- Support, Network, and group experiences reuse the same attachment API and storage boundary.

## Functional requirements

1. Current authorized conversation participants may stage attachments.
2. Attachments may be PDF, JPEG, PNG, WebP, plain text, or DOCX only.
3. Attachment size shall be between 1 byte and 10 MiB.
4. A message may stage at most five attachments in the inbox experience.
5. Storage paths shall be scoped to `<conversation_id>/<uploader_id>/...`.
6. Only the uploader may bind a staged attachment to a message, and the target message must belong to the same conversation and sender.
7. Sent attachments remain immutable message history; only staged attachments may be deleted by the uploader.
8. Authorized participants receive signed download URLs; the bucket itself remains private.
9. Revoked relationship, Network connection, or group membership immediately removes attachment read/upload/delete authority through the shared active-conversation helper.

## Least privilege

- Anonymous users receive no metadata-table or Storage attachment authority.
- Authenticated users receive metadata SELECT, INSERT, and DELETE subject to RLS.
- Authenticated UPDATE authority is limited to `message_id` for staged-to-sent binding.
- No client may update attachment lineage, uploader identity, storage path, MIME type, byte size, or creation time.

## Privacy and security

Attachment contents are private. Signed URLs are short-lived. Authorization is evaluated from current canonical Messaging context rather than cached participant rows alone.

## Observability

Upload, removal, and authorization failures use the existing Messaging status/error experience. Attachment contents are not logged or copied into analytics.

## Definition of Done

- Bucket remains private and enforces MIME/size constraints.
- Metadata and Storage RLS remain participant-scoped.
- Anonymous grants are zero.
- Authenticated metadata UPDATE is `message_id` only.
- Existing support, Network, group, unread, report, and search behaviors remain green.
- CI, Database Certification, production build, and exact-head Vercel preview pass before merge.

## December 26, 2026 · Attachment access and draft isolation

Community Engineering owns the [handler](../../app/api/support-network/messages/attachments/route.ts) and [inbox](../../components/messages/InboxV2.tsx). Clients must send X-Playbook-Viewer and X-Playbook-Conversation, plus X-Playbook-Message for downloads. The authenticated session and current row-level permissions decide access. The handler reads visible metadata before and after signing, returns only the selected sent file, and keeps responses private and uncached. Refresh an older client to supply the selection headers.

Changing conversation or account invalidates pending file operations. The inbox drops late downloads after group access changes. An uncertain removal disables sending until confirmed or the user excludes the file locally. Exclusion does not confirm storage deletion. Removal still spans two storage systems. A signed URL already returned may remain usable for its 60-second lifetime. Hosted revocation, storage reconciliation and device behavior need independent verification before release.

Local evidence on the QA change from b5ca5fa4

- [Handler tests](../../tests/unit/messages/attachment-context.test.ts) initially failed 26 cases. All 26 and four existing source contracts passed after repair.
- [Inbox tests](../../tests/unit/messages/inbox-file-boundary.test.tsx) initially failed 12 cases. A subsequent check found sending remained enabled after uncertain removal. All 15 inbox cases and 16 existing group tests passed after repair.
- Simulated sessions, storage, database and browser events only. Targeted lint initially failed on the inline deadline clock check. After extracting the time check, lint, isolated types and diff checks passed. The earlier cached build stop remains open.

Local SHA-256 log fingerprints

- Handler initial a024cb62e544d0e499a75752bb252d5e95d6e8b5e3809db2080a267d7725128d
- Handler final b57d0d2769c4970c90d8baf2975fdda8bd5881067bd788bcfa4c668011126834
- Inbox initial 860c296be265e647dfdebdacc7441fef21bb931a352c4cfa2348a422f9f416f4
- Removal initial fd64e0eaefdf525990168ab30bc56c0d286d5ee48c235bdfe92a698a8aac43fe
- Inbox final 00fd1e25eb7ad7c69e2ca3684874cd02cae92386b1b43c643e322de4f0ae4d30
