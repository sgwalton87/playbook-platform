# Record résumé

Playbook OS Engineering · December 22, 2026

## Purpose

Help Scholars draft a résumé from their own records. No new schema, public shares, publishing authority, feed or model calls.

## Record résumé · M16, M21 and M22

The [draft](../../components/playbook-record/ResumeEvidence.tsx) loads the existing authenticated export only on request. It links typed IDs to self-reported achievements or dated Playbook completions. Never infer an external issuer or outcome. Select, reorder and optionally save IDs for the current tab, then reload evidence to restore. Wording is a reversible template for dated completions. It excludes numeric titles. No saved descriptions, hours or free-text metrics flow into suggestions.

A fresh owner check precedes PDF creation. Missing or changed evidence requires review. Visibility relies on the credential SELECT policies from [#543](https://github.com/sgwalton87/playbook-platform/pull/543). Check those policies on the target before release. Prior files and open snapshots cannot be recalled. Session storage is optional and contains source identifiers. It is unsuitable for public kiosks. Full source editing, cross-device recovery, external issuer verification and continuous invalidation are outside this slice.

## Verification and rollback

Run [draft tests](../../tests/unit/application-workspace/resume-evidence.test.tsx). They use fixtures, mocked owner responses and PDF input checks. Before release verify the signed-in flow, PDF reading order and mobile layout, and check the production baseline. Revert the application change if needed. No database rollback is required.

## Unofficial copies

The [preview formatter](../../lib/playbook-record/print.tsx) selects saved fields for unofficial PDFs.
The [transcript](../../app/transcript/page.tsx) and its [PDF](../../lib/scholar/transcriptPdf.tsx) distinguish missing activity hours from a reported zero.
In [saved achievements](../../components/playbook-record/SavedAchievements.tsx), open **More export options** to prepare a JSON link for the matching items. Closing the options releases the link.
The [PDF regression](../../tests/unit/application-workspace/scholar-pdf.test.ts) uses synthetic data and the bundled font. It does not certify iPhone file saving.
