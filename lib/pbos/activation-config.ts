import { privateInvocationConfigured } from "../../pbos/connector/cloud-run-invocation";
import type { SupportedScholarRecordRole } from "@/lib/pbos/scholar-onboarding-service";

const RUNTIME_KEYS = [
  "PBOS_API_URL",
  "PBOS_ORGANIZATION_ID",
  "PBOS_CONNECTOR_ID",
  "PBOS_CONNECTOR_KEY_ID",
  "PBOS_CONNECTOR_SECRET_BASE64",
] as const;

const APPROVAL_KEYS: Record<SupportedScholarRecordRole, readonly string[]> = {
  SCHOLAR: [
    "PBOS_SCHOLAR_IDENTITY_APPROVAL_ID",
    "PBOS_SCHOLAR_EXCHANGE_APPROVAL_ID",
  ],
  SCHOLAR_ATHLETE: [
    "PBOS_SCHOLAR_ATHLETE_IDENTITY_APPROVAL_ID",
    "PBOS_SCHOLAR_ATHLETE_EXCHANGE_APPROVAL_ID",
  ],
  TRANSITION_YOUTH: [
    "PBOS_TRANSITION_YOUTH_IDENTITY_APPROVAL_ID",
    "PBOS_TRANSITION_YOUTH_EXCHANGE_APPROVAL_ID",
  ],
};

export function getMissingPbosActivationConfiguration(
  role: SupportedScholarRecordRole,
  environment: Readonly<Record<string, string | undefined>> = process.env
): string[] {
  const missing = [...RUNTIME_KEYS, ...APPROVAL_KEYS[role]].filter(
    key => !environment[key]?.trim()
  );
  if ((environment.VERCEL_ENV === "production" || environment.PBOS_GOOGLE_PROVIDER) && !privateInvocationConfigured(environment)) {
    missing.push("PBOS_GOOGLE_PROVIDER");
  }
  return missing;
}

type JourneyApproval = "PBOS_APPLICATION_JOURNEY_APPROVAL_ID" | "PBOS_OPPORTUNITY_JOURNEY_APPROVAL_ID" | "PBOS_SUPPORT_REQUEST_APPROVAL_ID";

// Configuration presence only. The signed runtime still enforces authorization.
export function hasJourneyConfiguration(approval: JourneyApproval, env: Readonly<Record<string, string | undefined>> = process.env) {
  if ((env.VERCEL_ENV === "production" || env.PBOS_GOOGLE_PROVIDER) && !privateInvocationConfigured(env)) return false;
  return [...RUNTIME_KEYS, approval].every(key => Boolean(env[key]?.trim()));
}
