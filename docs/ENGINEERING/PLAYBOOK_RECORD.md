# Playbook Record™

The Playbook Record™ is the canonical engine for lifelong achievement.

The Scholar Record™ is the learner-facing view of the Playbook Record.

## Rule

Internally, engines should be designed around the Playbook Record.

Role-specific experiences may present that record as:

- Scholar Record™
- Scholar-Athlete Record™
- Educator Record™
- Coach Record™
- Mentor Record™
- Organization Record™
- Alumni Record™

## Architecture

Playbook Record™  
↓  
Role-Specific Views  
↓  
Portfolio, Timeline, Resume, Opportunity Engine, Compass AI

## Private downloads on the release branch

Playbook Engineering · December 22, 2026

The [Record](../../app/api/record/export/route.ts) and [learning](../../app/api/record/learning/route.ts) JSON downloads include the course identifier alongside each credential ID to distinguish same-title completions. The identifier does not establish issuer identity. Shared projections exclude it. Both download controls send the owner of the visible page for comparison with the current session. The server decides access and checks learner authority again before returning the file.

The hosted activity table provides total_hours only. Keep that projection until the separate activity migration is reconciled. Unknown hours stay unknown. Use the [download tests](../../tests/unit/application-workspace/owner-download.test.tsx) and test session changes with disposable data only. This release does not migrate data, authorize erasure, or enable issuer revocation.

### Record download and recovery checks (December 25, 2026)

Record, résumé and learning downloads walk ascending IDs using the exact filtered count remaining before each page limit. A short page can reflect a server cap. Missing counts, unexpected count changes, repeated IDs or a missing page stop the download. A legacy hours column fallback is allowed only before any activity page has been read. An active Record count above one is a conflict even when the server returns a single row. This does not guarantee a snapshot across simultaneous same-count edits.

The export reconciliation audit compares handler output to synthetic SQL with a 37-row cap. The Record summary database test compares pre-upgrade IDs, achievement linkage, mentor visibility, private receipts and replay after a separate PGlite restore. Auth and transport are simulated. Neither test substitutes for fresh and legacy hosted recovery receipts or independent review.
