import { describe, expect, it } from "vitest";
import { assertScholarActivation } from "@/tests/acceptance/helpers/scholarActivationEvidence";

const provenance = ["owner", "identity", "scholar-onboarding-owner-health", "exchange"];
const dashboard = { role: "SCHOLAR", scholarRecordId: "owner", goalId: "goal", sectionIds: ["identity", "goals"], provenance };
const response = { ok: true, dashboard };
const scholar = { role: "SCHOLAR", id: "owner", onboarding_status: "DASHBOARD_READY" };
const projection = { scholar_id: "owner", scholar_record_id: "owner", goal_id: "goal",
  section_ids: dashboard.sectionIds, exchange_approval_id: "exchange", provenance, idempotency_key: "scholar-onboarding-owner" };
const verify = (status: number, body: unknown, profile: unknown, saved: unknown) =>
  assertScholarActivation("owner", "identity", "exchange", status, body, profile, saved);

describe("disposable Scholar activation evidence", () => {
  it("matches the completion to the persisted owner and approval references", () => {
    verify(200, response, scholar, projection);
  });
  it.each([
    [202, response, scholar, projection],
    [200, { ...response, activationState: "pending-pbos-activation" }, scholar, projection],
    [200, { ok: true }, scholar, projection],
    [200, response, { ...scholar, role: "FAMILY" }, projection],
    [200, response, { ...scholar, onboarding_status: "GOALS_CAPTURED" }, projection],
    [200, response, scholar, null],
    [200, response, scholar, { ...projection, scholar_record_id: "peer" }],
    [200, response, scholar, { ...projection, exchange_approval_id: "other" }],
    [200, response, scholar, { ...projection, goal_id: "other" }],
    [200, response, scholar, { ...projection, section_ids: ["identity"] }],
    [200, response, scholar, { ...projection, provenance: [] }],
    [200, { ok: true, dashboard: { ...dashboard, provenance: ["exchange"] } }, scholar, { ...projection, provenance: ["exchange"] }],
  ] as const)("rejects incomplete or inconsistent evidence %#", (status, body, profile, saved) => {
    expect(() => verify(status, body, profile, saved)).toThrow("Incomplete or mismatched");
  });
});
