# PGDS-001 Playbook Product Shell Canon

PGDS-001 binds every visible Playbook route to the canonical futuristic navy, cream, and orange product-shell language already governed by the Playbook design-system sources.

This package is a target contract. It does not assert that a route has been visually transformed or accepted. Each phase must implement responsive desktop/mobile states, role-appropriate navigation, real data, accessibility, and visual evidence before certification.

Authority sources:
- `docs/design/PLAYBOOK_DESIGN_SYSTEM.md`
- `docs/UI_DESIGN_SYSTEM.md`
- `styles/playbook-tokens.css`
- `app/globals.css`
- `components/shell/UnifiedAppShell.tsx`

## Responsive interaction targets

Playbook Product Design and OS Engineering · December 14, 2026

The [original boards](../scholar-dashboard/README.md) govern the visual hierarchy. Preserve the Experience Board's dark navigation, white work area, compact progress summaries and orange primary action. Follow Starting Five for ordered tasks and trusted relationships. Use the existing PlaybookLogo, shell and token palette. The [manifest](manifest.json) assigns a pattern to every [route](../../CANONICAL_ROUTE_MAP.md). Patterns specify layout only. Routing, authorization and role policy remain authoritative.

Use one heading and one primary task. Below 651 px, stack filters above results, use full-width actions, and collapse navigation. At 651–1023 px wrap the toolbar before truncating a label. At 1024 px and up retain the navigation rail and constrain the reading area to 1120 px. Keep targets at least 44 px tall, show keyboard focus, support reduced motion and announce changed counts politely. Never use color alone for availability.

| Pattern | Composition and interaction |
| --- | --- |
| search | Put a labelled search field, reset and count above a stable list. Match only permitted display fields. Badges use name and description, Certificates use credential and course, Community events use title, description, location and type. Albums use title, category and description. Recruiting uses school, sport, division and coach. Reset restores the list and input focus. |
| availability | One unchecked filter with count and reset. Store requires both stock and sufficient balance. Mentorship requires open seats. Events include unlimited capacity. Unknown eligibility stays out of filtered results. Refresh on server rejection and preserve the filter. Never promise a reservation. |
| checklist | Place an expandable checklist beside the relevant action. Scholarships cover sponsor, fees and privacy. Mentor Connect covers goals, expertise and time. Each box works independently. Explain that checks are local and confer no verification. |
| decision | Recommendation cards offer independent accept and undo controls. Explain that selections reset on reload. Keep the Scenario Lab disclosure adjacent to the current estimate and update it on every scenario change. |
| dashboard | Show role, priority action and progress first. Put secondary cards in reading order beneath. Preserve PGSL-007 on the Scholar dashboard. |
| access | Keep one task per step with visible progress, inline recovery and a safe return. Hide invitation and callback secrets. |
| public | Use a single public masthead, readable text column and clear onward link. |
| conversation | Keep sender, timestamp and message grouped. Preserve draft and reading position across recoverable errors. |
| detail | Show parent link, object identity, metadata and authorized actions in that order. Provide a safe unavailable state. |
| operations | Use the existing operator navigation once. Keep environment and scope visible before privileged controls. |
| workspace | Group by task. Place the current stage before supporting material. Stack fields in label order and keep validation adjacent. |

### State contract for every pattern

| State | Required treatment |
| --- | --- |
| loading | Reserve card space and mark the region busy. Suppress empty messages. |
| ready | Present authorized content, context and available actions. |
| empty | Distinguish first use from zero matches. Show the relevant next step or reset. |
| error | Explain the failed step, keep safe input and offer retry. |
| denied | Reveal no private details. Offer an allowed return or sign-in path. |
| offline | Mark stale data clearly. Disable operations needing confirmation. |
| pending | For submitted actions keep the label visible and prevent duplicate requests. |
| confirmed | Announce success after confirmation. Distinguish temporary local choices from saved changes. |

### Mapping certificate

The [readiness record](../../../../pbos/readiness/048-canon-design.json) binds the route map and manifest to the source inventory. Two former course paths now use the dynamic course detail target. PBOS reported zero missing routes and zero missing design identifiers on the candidate. This certifies coverage only. Visual acceptance of implemented pages and production role journeys remains open.

Open [the interactive sample](patterns.html) from a local checkout. Sample records and the preview selector are confined to this document. Run `npm test -- tests/unit/design/product-shell.test.ts` and `CHROME_BIN=/usr/bin/chromium node scripts/audits/product-shell-preview.mjs` from the repository root. The second command covers eight collection views at 320, 390, 768 and 1440 px. It checks keyboard filtering, count changes, reset, focus and horizontal fit.

[Mobile search example](Badges390.png) · [Desktop availability example](Events1440.png)
