# Staged course entry and baseline receipt replay

- **Owner:** Playbook OS Engineering
- **Last updated:** December 18, 2026
- **Purpose:** Prove a revision-pinned entry boundary before mounting optional baseline offers.

The new server-only staging seam derives an onboarded learner from verified application auth, then asks a trusted provider to lock the learner/course/revision. Metadata returns only course title, revision, lesson keys and titles. An explicit lesson request must match the active published revision and manifest, then obtain the immutable first-content marker before releasing content. The provider must not resolve the response before the same transaction commits. The marker is a conservative server delivery commitment, not proof the learner viewed a particular screen. Metadata never records it.

The survey and content providers must use the same lock and authoritative revision. If a baseline receipt committed before lesson delivery, an exact baseline retry after lesson delivery acknowledges only that receipt by fingerprint. A changed retry does not replace it. If delivery won and the slot is empty, the same lookup returns unavailable; it cannot insert a late baseline. Unknown timing still does not query or record a baseline. Verified after-completion, credential and reward behavior remains unchanged.

No real content provider or new HTTP route is installed, no live course hydration or completion changed, and the unbound seam returns unavailable. When wiring the signed-in app, isolate the staged metadata preview from current GET (which sends lesson content and auto-opens a lesson). Keep Continue immediately available with no survey submission; when a provider outage or alternate route permits untracked exposure, exclude that learner/revision from baseline measurement rather than block learning or later declare exposure absent. Confirm existing course media/direct content paths, permissions, shared-lock durability, and exact revision agreement first. Use the product browser to verify first entry, reload/tab races, skip, and unchanged completion. This draft proves synthetic contract behavior, not the live app.
