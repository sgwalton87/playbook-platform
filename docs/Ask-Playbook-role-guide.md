# Ask Playbook with AI off

Playbook Engineering and the knowledge and privacy owner maintain this guidance. Updated December 25, 2026.

## Purpose

Help someone find the right tool without guessing their progress or looking up private documents. Open **More tools → Ask Playbook** or follow step eight of the first journey. At [Home](../app/home/page.tsx), type a question or select an example. Check the source, read what remains unknown and follow the link. Return to the dashboard using the role link above the form.

## Account and content boundaries

The [guide](../lib/oracle/roleGuide.ts) uses fixed answers and [role navigation](../lib/navigation/roleNavigation.ts). The page rechecks the signed-in user and their own profile before answering. Active public accounts need completed onboarding and a canonical stored role. Only a stored operator role opens an operator guide. The [learner role list](../lib/auth/learner-authority.ts) limits the DSR shortcut. Each destination remains responsible for enforcing access.

The page does not send the question to a service, put it in a URL, or save it in local storage. It clears guidance on account changes and when leaving the page. No document retrieval, model, personal scores, approval or posting permission is provided. A supervisor uses the invitation for their assigned entry. For an unrecognized question, the guide offers a route back to the role dashboard.

## Verification questions

The guide distinguishes account setup, recommendation evidence and Digital Scholar Record™ requests. If someone asks only how to verify, the guide asks which topic they mean. Account questions lead back to the current dashboard. A typed trust score is never treated as evidence. Only learners with Compass in their navigation get the Compass handoff for trust questions. See [Compass guidance](./ENGINEERING/COMPASS_GUIDANCE_EVIDENCE.md) for the distinction between a measured zero and missing information.

For public Record visibility, the learner handoff explains [Public Record preview](../components/playbook-record/PublicRecordPreview.tsx) and the limits of withdrawing a link. It cannot identify recipients or recall copies. Other roles stay on their own dashboard. Message and Feed questions take precedence over a mention of a mentor or scholarship. Guidance never establishes audience or permission.

## Evidence and limits

Run the [component tests](../tests/unit/home/ask-playbook.test.tsx) and [navigation tests](../tests/unit/navigation/feed-discovery.test.tsx) with Vitest. Run `node scripts/qa/launch/isolated/ask-mobile.mjs` with Chrome installed. The browser fixture intercepts requests and replaces authentication and Next links. It checks display and handoff destinations, without visiting them.

These source paths support only the AI-off handoff in [T26](../scripts/qa/launch/manifest.json). The frozen manifest remains unchanged. Reconcile the new manifest fingerprint before any new candidate run. T05, T13 and T23, connected staff and learner separation, approved and restricted sources, stale information, hostile instructions, revocation across tenants and independent review remain required.

### Local results on the QA change based on f13896a0

The first six-suite run passed 70 tests. The browser harness initially stopped because its synthetic link module could not resolve the JSX runtime. Setting the module resolution directory fixed the harness. After adding a canonical-role check and a test for unsupported operator links, all 71 focused tests passed with zero skipped. TypeScript passed. Both 375 and 1280 pixel fixtures verified DSR and Compass destinations, the mentor handoff to public news, removal of guidance for an inactive user and zero outbound requests.

Redacted evidence fingerprints (SHA-256) for these local files, without host paths or private logs

- Initial unit report `99ccf8cbccacdf6b135bed404a0528dca3352a9fb0eac7e8c52c0c58ef68f26f`
- Failed harness log `4d0240f57637ad07da38bebe7019cc00474ebf1824e89916380005d652a9512a`
- Canonical-role report `4300932a80256bd44d55d1914572a616709c2fc39446eb7ec8dd52a82b034f48`
- Corrected browser logs `0ac2c62410c16743ee86999a95e900d32a9e258e1575e3028236329fbf1c07fa`
- Pre-commit lint initially rejected synchronous loading state in the mount effect. Failed lint log `4cb3f35c39e45f5cfc8beb8567ac92b2b610829eb09759abefeecff49fc52ecb`
- A focused lint check still rejected the initial check (log `06d3d2adcfbefb545ca1090ece1147ca99626e28770f11aa06b061fe127be9d7`). After scheduling the initial read behind the auth subscription and moving loading state to the request handler, focused lint and types passed. Both browser widths matched the prior result. Final 71-test report `21a438ae141b27300f46050c5c0768cddcc131f0e655b5e9d7a2028d3841c001`

## Community safety guidance

For active public roles that have finished onboarding, Ask Playbook points community safety receipt and re-signing questions to Profile → My Agreements. Withdrawal records a decline and leaves sharing permissions unchanged. Operators stay on their dashboards. The guide never reads or changes a receipt. Guardian approval, partner contracts and DSR visibility remain separate.

## Profile visibility from Home

An active learner who has completed onboarding can choose **Who can see my profile?** on [Home](../components/home/PlaybookHome.tsx). The guide rechecks the signed-in account and role before linking to [Profile privacy](../app/profile/privacy/page.tsx). A response never changes visibility. Other roles return to their own dashboard. A public profile, Feed post and shared Digital Scholar Record have separate controls. Withdrawing one does not withdraw the others.

## Operator examples

The [Studio Inspector](../app/studio/inspector/page.tsx) compares a fictional learner with no coursework. Select **Sample courses** or **No courses**. Empty inputs show missing evidence rather than a score or completed check. The [Oracle sample](../app/studio/oracle/page.tsx) always starts with fictional data. Use the Home link for your own role guide. The operator layout and destination access checks are unchanged.

The [answer engine](../lib/oracle/OracleEngine.ts) uses the [course catalog](../lib/academic-intelligence/transcript/CourseOntology.ts) and [opportunity catalog](../lib/opportunity-graph/ontology/OpportunityOntology.ts). It requires explicitly completed coursework and a matching reason before listing an example. A catalog item's default weight alone cannot support an answer. A named catalog course narrows the examples. Scholarship and mentor questions filter the appropriate types. The console shows up to three distinct examples with the course and a matching reason. These are illustrative pathways. The engine does not verify enrollment, awards, eligibility, deadlines or live listings.

For academic questions the answer distinguishes zero credits from missing credits and withholds the combined readiness estimate when grades or A-G categories are incomplete. The sample trust score comes from the fictional fixture. A DSR question links to the user's own Record without retrieving or verifying entries.

## December 25 isolated checks

Before corrections, 13 Oracle, 24 privacy routing and six Inspector checks failed. The final focused runs in the isolated checkout passed 225 distinct checks across six files.

- 192 checks in [Ask Playbook](../tests/unit/home/ask-playbook.test.tsx) and [role guidance](../tests/unit/home/role-guidance-recovery.test.tsx) covered the simulated Home surfaces. The new privacy question went to Profile privacy for three learner roles and to the appropriate dashboard for the other 14 roles.
- 33 checks in [Oracle](../tests/unit/oracle/oracle.test.ts), [answer evidence](../tests/unit/oracle/oracle-answers.test.tsx), [Studio tools](../tests/unit/studio/studio-tools.test.ts) and [Inspector](../tests/unit/studio/inspector-evidence.test.tsx) used local fixtures. This total includes the earlier 23 Oracle checks once.
- TypeScript and the diff check passed. Lint reported one existing image warning in BrandPartnerLogoControl. No external model, provider, real account or live data was used.

Full integration, browser and device behavior, signed-in operator access, connected retrieval, T26 and independent acceptance remain open. The earlier build stop with cached Next.js 16.4.2 remains in effect. The repository requires 16.4.6.
