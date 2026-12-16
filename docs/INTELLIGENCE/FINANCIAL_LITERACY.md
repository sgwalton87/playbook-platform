# Financial Literacy Journey

## Purpose
Specify how a future financial literacy journey can extend existing courses, achievements, athlete finance, and reward-economy capabilities.

## Ownership
Owned by Playbook OS Engineering.

## Last Updated
July 25, 2026

## Related Documents
- [Canonical Student Record](./CANONICAL_STUDENT_RECORD.md)
- [Intelligence architecture](./ARCHITECTURE.md)
- [Career Journey](./CAREER_JOURNEY.md)

## Mission and Purpose
Build practical financial confidence through education, reflection, verified milestones, and trusted-human support—not individualized financial advice or autonomous financial decisions.

## Repository Status — Represented by Existing Functionality

### Already Implemented
- **Existing database:** `athlete_financial_entries` in [`supabase/migrations/20260704_scholar_athlete_os.sql`](../../supabase/migrations/20260704_scholar_athlete_os.sql); `coin_ledger`, `reward_events`, store products/redemptions and RLS in economy migrations.
- **Existing domain/UI:** [`lib/store-economy/`](../../lib/store-economy/), [`lib/economy-integrity/`](../../lib/economy-integrity/), reward modules, [`app/economy/`](../../app/economy/), [`app/reward-economy/page.tsx`](../../app/reward-economy/page.tsx), store and course/certificate surfaces.
- **Current inputs/outputs:** learning/reward activity, athlete financial records and redemptions produce balances, events, entries, achievements/certificates, and notifications.

These capabilities are not evidence of a general financial literacy journey, budgeting service, or advisory engine.

## Current Limitations
There is no evidenced cross-population curriculum graph, competency model, assessment contract, general milestone state, or advice-safety policy. Virtual coins/rewards must not be confused with real money or financial competence. Athlete financial entries are domain-specific.

## Required Extensions
- Extend existing course/journey primitives with versioned literacy competencies and milestones.
- Record course completion/certificates as existing achievements/evidence; keep sensitive reflections or financial entries separately permissioned.
- Provide educational scenarios and explanations with prominent “education, not advice” boundaries.
- Let Scholars invite family/mentors/counselors through existing support relationships; do not expose sensitive values by default.

## Engineering Readiness

| Area | Specification |
|---|---|
| Dependencies | Courses/certificates, Scholar Record, journey, economy integrity, permissions, support network, notifications. |
| Complexity | High due to safety, age, jurisdiction, accessibility, and sensitive-data requirements. |
| Risks | Harmful advice, privacy exposure, coercive gamification, confusing rewards with money, inequitable assumptions. |
| Validation | Expert content review, age/privacy/legal review, scenario tests, consent/RLS tests, accessibility, no-advice language audit. |
| Success metrics | Competency completion and retention, confidence change, help-seeking, privacy incidents (target zero), opt-out satisfaction—not spending. |

## Future Vision
Adaptive educational pathways may recommend the next lesson from demonstrated competencies. They must avoid product recommendations, credit/investment decisions, or claims of guaranteed outcomes, and should encourage qualified human guidance.


## FIN-03 | Currency and rewards · 15 December 2026

Engineering owns the [unit checks](../../lib/amounts.ts). The athlete summary accepts its existing dollar inputs and calculates in integer cents. Unknown currencies, fractional cents and unsafe totals fail closed. Existing unlabelled athlete entries retain the USD convention. Workshop balances use invoice cents only. Coins and experience points come from separate fields in the reward ledger. Each amount carries its own unit while computing totals, and incompatible additions and subtractions are rejected.

The reward store displays Playbook coins and XP separately and keeps unavailable balances unknown. Example screens are labelled and link to the account store. The [invoice summary](../../app/admin/workshop-finance/PaymentTotals.tsx) identifies US dollars and separates pending funds. Existing database commands retain authority for redemption. No exchange, banking connection, student finance access or schema change is introduced. External numeric contracts still depend on correct units at ingestion. These checks cannot identify a mislabelled number.

Run the [unit separation tests](../../tests/unit/economy/units.test.tsx), existing reward, athlete, store and finance tests and the workshop browser rehearsal using synthetic data. Review currency labels with assistive technology before release. Revert the change to roll back the presentation and types. Preserve financial and redemption history.
