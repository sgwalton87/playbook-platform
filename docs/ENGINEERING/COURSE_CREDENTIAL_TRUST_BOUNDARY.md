# Course-completion certificate trust boundary
**Owner:** Playbook OS Engineering
**Updated:** December 18, 2026

## Purpose
The Certificate Vault distinguishes a Playbook course completion from independently verified academic evidence. It retains separate credential IDs even if titles match, does not invent a module count, and presents a safe error instead of an empty collection when the query fails. This is a display change only. It does not change course completion, credits, badges, or the issuer decision service.

## M40 follow-through (not implemented here)
The current learning transaction persists completion, credential, badge, coin and XP receipts. The separately governed Record issuer process acts on achievement evidence scopes, not learning-credential rows. Do not reuse a mentor identity or infer revocation by deleting a credential or reward row. Before enabling withdrawal, define the accountable issuer, scoped authorization, audit event, and versioned projection contract.

In an approved isolated environment, demonstrate all of the following on an exact revision: course completion and retry produce one credential and one badge; authorized withdrawal preserves the original issuance and audit history; the Record, badge and export surfaces recheck current status; an unrelated actor cannot withdraw the claim; and coins, XP and their receipts are unchanged. Check whether any existing downloaded artifacts require an explicit point-in-time label. Hosted verification and mission acceptance remain separate.

Related: [Database authority](../DATABASE.md), [release gates](../RELEASE_PROCESS.md), and [Certificate Vault](../../app/certificates/page.tsx).
