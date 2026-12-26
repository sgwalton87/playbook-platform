export const CONSENT_VERSION = "public-profile-v1";

export type PrivacyStatus = {
  profile_visibility: "private" | "public";
  active_consent: boolean | null;
  consent_version: string | null;
  consented_at: string | null;
  revoked_at: string | null;
};

function timestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

// Both RPCs return one row per signed-in owner. A missing row is not a private profile.
export function privacyStatus(value: unknown): PrivacyStatus | null {
  if (!Array.isArray(value) || value.length !== 1) return null;
  const row: unknown = value[0];
  if (!row || typeof row !== "object") return null;
  const { profile_visibility, active_consent, consent_version, consented_at, revoked_at } =
    row as Record<string, unknown>;
  if (profile_visibility !== "private" && profile_visibility !== "public") return null;
  if (active_consent !== null && typeof active_consent !== "boolean") return null;
  if (consent_version !== null && (typeof consent_version !== "string" || !consent_version.trim())) return null;
  if (consented_at !== null && !timestamp(consented_at)) return null;
  if (revoked_at !== null && !timestamp(revoked_at)) return null;
  if ((consent_version === null) !== (consented_at === null)) return null;
  if (revoked_at && (!consented_at || Date.parse(revoked_at) < Date.parse(consented_at))) return null;
  return { profile_visibility, active_consent, consent_version, consented_at, revoked_at };
}

export function visibility(status: PrivacyStatus | null) {
  if (!status) return "Unknown";
  if (status.profile_visibility === "public" && status.active_consent === true &&
      status.consent_version === CONSENT_VERSION && status.consented_at && !status.revoked_at) return "Public";
  if (status.profile_visibility === "private" && status.active_consent === false &&
      (!status.consented_at || status.revoked_at)) return "Private";
  // Preserve withdrawal for inconsistent or legacy flags without offering publication.
  return "Unknown";
}

export function confirmedChange(previous: PrivacyStatus, command: PrivacyStatus | null,
  current: PrivacyStatus | null, publish: boolean): boolean {
  const target = publish ? "Public" : "Private";
  if (!command || !current || visibility(command) !== target || visibility(current) !== target) return false;
  if (command.consent_version !== current.consent_version || command.consented_at !== current.consented_at ||
      command.revoked_at !== current.revoked_at) return false;
  // A withdrawal retains any existing consent receipt.
  return publish || (previous.consent_version === current.consent_version && previous.consented_at === current.consented_at);
}
