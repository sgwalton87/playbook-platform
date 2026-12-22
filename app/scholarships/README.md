# Scholarship Finder

This route is a Scholar-focused view of the canonical Marketplace Opportunity Catalog. It owns no scholarship listing data and creates no separate application system.

## Listing review and self-check · December 21, 2026

Playbook OS Engineering maintains the [date gate](../../lib/scholarships/listing-readiness.ts) and [listing review](../../lib/scholar/scholarship-review.ts). A calendar date does not tell us the sponsor's cutoff. Hold the workspace action from the first possible start of that day worldwide. Keep HTTPS references available and ask the Scholar to confirm missing information. For review, use 90 days since publication as a conservative freshness reminder and pause the action at that point. This is an editorial assumption, not a sponsor deadline. Unknown renewal terms and award details remain explicit. Current catalog data lacks structured renewal terms and verified sponsor time zones.

Each published eligibility line is a self-check prompt. Optional topic matches cannot override unmet requirements. The sponsor makes the final decision. Answers are local component state and clear on reload. No automatic submission or eligibility prediction occurs. Check [component coverage](../../tests/unit/academic/scholarship-review.test.tsx) and rerun the disposable signed-in journey on the exact candidate before release. Roll back the UI together with the helper. No data changes are needed.
