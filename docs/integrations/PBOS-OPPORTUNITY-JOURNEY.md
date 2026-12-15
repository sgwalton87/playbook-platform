# Governed Opportunity Journey

The CIP-048 opportunity journey replaces demo courses and browser-only state with authenticated Scholar evidence, explainable deterministic matches, owner-scoped Supabase persistence, and signed PBOS lifecycle events.

The browser never submits an owner ID. The route derives ownership from the authenticated Supabase session. Discovery stores only matches with concrete reasons. Save and dismiss use a staged durable decision; the final state becomes delivered only after PBOS accepts the signed event. PBOS rejection leaves a visible pending record for governed recovery instead of claiming success.

Required server-only configuration: `PBOS_API_URL`, `PBOS_ORGANIZATION_ID`, `PBOS_CONNECTOR_ID`, `PBOS_CONNECTOR_KEY_ID`, `PBOS_CONNECTOR_SECRET_BASE64`, and `PBOS_OPPORTUNITY_JOURNEY_APPROVAL_ID`.

Completion requires independent typecheck, tests, lint, production build, owner-isolation tests, keyboard and screen-reader review, responsive viewports, and human certification of the exact pull-request revision.

## Production availability · December 15, 2026

Playbook Engineering maintains the [opportunity route](../../app/api/pbos/opportunities/route.ts) and [workspace route](../../app/api/application-workspaces/route.ts). Authenticated reads report writesAvailable based on the server configuration for each journey. This flag cannot authorize a write or prove runtime health. Missing configuration returns 503 before signed delivery. Published listings load independently. Applications require PBOS_APPLICATION_JOURNEY_APPROVAL_ID and support requests require PBOS_SUPPORT_REQUEST_APPROVAL_ID alongside the shared runtime settings. Use production registrations only. Verify signed delivery before certifying the journey.

## Private Cloud Run invocation · December 15, 2026

Playbook Engineering maintains the [server transport](../../pbos/connector/signed-server-transport.ts). For Vercel Production only, set PBOS_GOOGLE_PROVIDER to the complete Google workload identity provider audience starting with //iam.googleapis.com/projects/73684447076/locations/global/workloadIdentityPools/. The proposed service origin is https://pbos-core-73684447076.us-west1.run.app. Verify the deployed service URL before setting PBOS_API_URL to that origin plus /pbos/v1. A different origin requires a reviewed code change.

Use a dedicated provider restricted to the exact Vercel issuer, audience, team, project and production subject. Only that subject may impersonate pbos-playbook-invoker in playbook-platform-500403. Grant the invoker Cloud Run invocation only on pbos-core. Keep runtime storage access and build permissions separate. Never put a Google private key in Vercel.

Each request exchanges a Vercel workload token at Google STS, requests an ID token for the service origin, and includes it in X-Serverless-Authorization alongside the original signed PBOS request. Redirects are rejected. Test successful signed health with an approved synthetic identity, then check that a preview identity and an unauthorized caller cannot invoke the service. Tests with simulated exchanges do not establish production reachability. Disable the journey settings to roll back while retaining Cloud Run authentication.

## Signed learner identity · December 15, 2026

Opportunity discovery, decisions, workspace updates and support requests share the learner role derived from the signed-in user's completed profile. A Scholar Athlete keeps the same authority across these actions. Client input cannot choose that authority. Existing role conflicts require independent reconciliation. The connector must refuse to overwrite an earlier mapping.
