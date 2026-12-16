// Read-only checks on an independently authorized disposable connector journey.
// These assertions never configure the connector or authorize activation.
export function assertScholarActivation(
  owner: string, identityApproval: string, exchangeApproval: string,
  status: number, response: unknown, scholar: unknown, projection: unknown,
) {
  const reject = () => { throw new Error("Incomplete or mismatched Scholar activation evidence"); };
  const row = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return reject();
    return value as Record<string, unknown>;
  };
  const body = row(response);
  if (status !== 200 || body.ok !== true || "activationState" in body ||
      ![owner, identityApproval, exchangeApproval].every(value => value.trim().length > 0)) reject();
  const result = row(body.dashboard);
  const profile = row(scholar);
  const saved = row(projection);
  const key = "scholar-onboarding-" + owner;
  if (profile.id !== owner || profile.role !== "SCHOLAR" || profile.onboarding_status !== "DASHBOARD_READY" ||
      result.role !== "SCHOLAR" || result.scholarRecordId !== owner || saved.scholar_id !== owner ||
      saved.scholar_record_id !== owner || saved.idempotency_key !== key ||
      typeof result.goalId !== "string" || !result.goalId.trim() || saved.goal_id !== result.goalId ||
      saved.exchange_approval_id !== exchangeApproval) reject();
  const sections = JSON.stringify(["identity", "goals"]);
  const provenance = result.provenance;
  if (JSON.stringify(result.sectionIds) !== sections || JSON.stringify(saved.section_ids) !== sections ||
      !Array.isArray(provenance) || !provenance.every(value => typeof value === "string" && value.trim()) ||
      ![owner, identityApproval, key + "-health", exchangeApproval].every(value => provenance.includes(value)) ||
      JSON.stringify(saved.provenance) !== JSON.stringify(provenance)) reject();
}
