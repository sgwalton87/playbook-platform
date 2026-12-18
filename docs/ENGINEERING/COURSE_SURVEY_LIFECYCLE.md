# Optional course survey lifecycle

- **Owner:** Playbook OS Engineering
- **Last updated:** December 18, 2026
- **Purpose:** Define reviewable wiring for optional course surveys without changing progress, completion, or credentials.

## Wiring after integration is approved

1. The private `GET /api/learning/courses/[slug]` already derives identity through `requireUser()`, resolves a published course, and reads the signed-in learner’s required lessons, responses, progress and historical credential. It does **not** currently expose a stable published revision, learner-entry receipt, or revision-bound completion fact. Add appropriately authorized server projections; do not infer “before first lesson” from no saved progress because opening a lesson may precede saving. Do not use the presence of a historical credential or the client’s progress percentage as proof of completion for the current revision.
2. In `app/courses/[slug]/page.tsx`, derive the optional survey offer after `hydrate(result)` using the current route’s verified snapshot and reset/reload it on route or identity changes. The existing hydration path auto-selects the next module via `setOpenModule`; in an eligible first-entry flow, review that behavior so lesson content does not open before the learner can see the optional baseline. They must still be able to continue immediately without submitting or waiting on any survey request. Place the offer by the course progress/status, outside required lesson controls. Before-first-lesson offer displays before opening lesson content but never blocks the lesson. After-completion offer appears only after the server confirms persisted completion with the same course revision and learner context; existing `complete(item)` must continue to work independently. Do not add survey operations to credential awards or learning completion POSTs.
3. Pass only the returned survey ID/version into the learner form (see #499). It uses a submit/skip adapter; keep the opaque participant context server-side and never put it in a survey URL, analytics payload or answer data. A missing scope, mapping, progress snapshot, or loaded receipts means no offer, not no course. A confirmed skip for the before phase does not suppress after feedback.
4. Durability is not implemented here. A future server adapter needs an access-controlled, idempotent receipt keyed on learner, course, revision and phase, written only on confirmed submit/skip, with skip kept even where no survey answers are written. Keep answers separate from the learning record, and do not link anonymous workshop answers. Until receipt hydration is known (`null` means unknown), do not infer an empty receipt list. Do not backfill genuine baseline data once the learner has entered lesson content. A missed/skipped baseline must not prevent after feedback; after-only responses are descriptive and excluded from matched change. Quarantine stale responses after a revision/account change and test refresh and multiple tabs with synthetic learner accounts.

## Related

- `lib/money-lab/course-survey-lifecycle.ts`: pure offer selection.
- `app/api/learning/courses/[slug]/route.ts`: existing authorized course state.
- #497: questionnaire catalog; #498: survey release coverage; #499: learner UI. They are separate draft scopes, not deployment or mission acceptance.
