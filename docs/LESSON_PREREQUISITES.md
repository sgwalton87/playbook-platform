# Finance lesson prerequisites

Playbook Learning Engineering · 16 December 2026

[Money in the Game](../app/courses/%5Bslug%5D/page.tsx) requires Money 101 for Athletes before a new learner saves work on Build Your First Budget or earns credit for it. Lesson positions only control display order. An existing completion remains valid after a curriculum change.

The [migration](../supabase/migrations/20261216204000_lesson_prerequisites.sql) checks the learner's own progress before writing responses or new completions. The course displays the requirement in its learning objectives. A direct database command returns P0039 for unmet prerequisites. For both work and completion the [course API](../app/api/learning/courses/%5Bslug%5D/route.ts) maps this code to a private, non-cacheable HTTP 400 response. The course alert names Money 101 for Athletes for this budget lesson. Other lessons receive a general prerequisite reminder. Database diagnostics stay private.

## Changing the rule

Use a reviewed transactional migration. Declare a JSON object keyed by stable lesson keys with arrays of required keys in the same course. Replace the private rule function and call the validator on the resulting graph in that same transaction. Reject self-dependencies, indirect cycles, missing keys and optional lessons. Update the displayed objective alongside the rule. No learner can author rules.

The [regression](../tests/unit/learning/lesson-prerequisites.test.ts) exercises actual completion and response commands. Keep [prior credit](COURSE_PRACTICE.md) when reordering or changing requirements. To roll back, restore the previous reviewed rule and guidance in a forward migration without deleting progress or receipts.
