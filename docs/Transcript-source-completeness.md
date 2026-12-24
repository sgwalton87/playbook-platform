# Complete transcript reads

Scholar Records Engineering · December 24, 2026

The [screen](../app/transcript/page.tsx) and [private PDF](../app/api/record/transcript/route.ts)
share [a reader](../lib/scholar/transcriptRows.ts) for A–G progress, credentials and activities.
Each read retains its owner filter and a deterministic ID order. The reader asks for the
exact visible count and advances by the number actually returned. A short first page
does not prove completeness. A missing total, changed total, repeated or missing ID,
unexpected empty page or later error stops rendering. The PDF can check for a missing
legacy activity store only on the first request. Authorization is checked again before
the PDF leaves the server.

Run the three transcript tests in tests/unit/academic/transcript-{rows.test.ts,recovery.test.tsx}
and tests/unit/application-workspace/transcript-pdf.test.ts with Vitest.
They simulate capped and incomplete responses. Counts and unique IDs cannot detect
every concurrent edit that leaves the count unchanged. Verify under isolated hosted
permissions before awarding connected credit. No change to sealed record issuance.
