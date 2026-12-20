import { describe, expect, it } from "vitest";

// Executable policy contract for M40, not application authentication or storage.
// Future integration tests should enforce these same decisions through the real server/database boundary.
type Scope = { issuer: string; course: string };
type Grant = Scope & {
  principal: string;
  kind: "steward" | "reviewer" | "appeals_reviewer";
  startsAt: number;
  expiresAt: number;
  disabled?: boolean;
};
type Reason = "duplicate_issuance" | "wrong_recipient" | "completion_not_recorded" | "issuance_rule_violation";
type Review = {
  scope: Scope;
  proposer: string;
  reviewer: string;
  holder: string;
  disputedIssuanceActors: readonly string[];
  originalDecisionActors: readonly string[];
  reauthenticated: boolean;
  reason: Reason | "appeal_upheld" | null;
  evidenceRef: string | null;
  responseWindowComplete: boolean;
  currentVersion: number;
  reviewedVersion: number;
  standing: "active" | "withdrawn";
  action: "withdraw" | "restore";
  now: number;
};

function mayRecordDecision(input: Review, grants: readonly Grant[]): boolean {
  const scoped = (principal: string, kind: Grant["kind"]) => grants.some(
    (grant) => grant.principal === principal && grant.kind === kind &&
      grant.issuer === input.scope.issuer && grant.course === input.scope.course &&
      !grant.disabled && grant.startsAt <= input.now && input.now < grant.expiresAt,
  );
  const conflicted = (principal: string) => principal === input.holder ||
    input.disputedIssuanceActors.includes(principal);

  if (!input.reauthenticated || !input.evidenceRef?.trim() || !input.responseWindowComplete ||
      input.currentVersion !== input.reviewedVersion || input.proposer === input.reviewer ||
      conflicted(input.proposer) || conflicted(input.reviewer) || !scoped(input.proposer, "steward")) {
    return false;
  }

  return input.action === "withdraw"
    ? input.standing === "active" && input.reason !== null && input.reason !== "appeal_upheld" &&
      scoped(input.reviewer, "reviewer")
    : input.standing === "withdrawn" && input.reason === "appeal_upheld" &&
      !input.originalDecisionActors.includes(input.reviewer) && scoped(input.reviewer, "appeals_reviewer");
}

const scope = { issuer: "fictional-playbook", course: "fictional-money-lab" };
const grant = (principal: string, kind: Grant["kind"], overrides: Partial<Grant> = {}): Grant =>
  ({ ...scope, principal, kind, startsAt: 0, expiresAt: 100, ...overrides });
const grants = [grant("steward", "steward"), grant("reviewer", "reviewer"), grant("appeals", "appeals_reviewer")];
const proposed: Review = {
  scope, proposer: "steward", reviewer: "reviewer", holder: "scholar",
  disputedIssuanceActors: ["original-issuer"], originalDecisionActors: [],
  reauthenticated: true, reason: "wrong_recipient", evidenceRef: "synthetic-evidence",
  responseWindowComplete: true, currentVersion: 2, reviewedVersion: 2,
  standing: "active", action: "withdraw", now: 50,
};

describe("M40 proposed credential withdrawal policy", () => {
  it("allows independent, current and exactly scoped review", () => {
    expect(mayRecordDecision(proposed, grants)).toBe(true);
  });

  it.each(["scholar", "parent", "mentor", "partner", "platform-admin", "support", "ai"])(
    "does not turn %s into withdrawal authority",
    (reviewer) => expect(mayRecordDecision({ ...proposed, reviewer }, grants)).toBe(false),
  );

  it.each<Partial<Grant>>([
    { issuer: "another-issuer" }, { course: "another-course" }, { expiresAt: 50 },
    { startsAt: 51 }, { disabled: true },
  ])("rejects unrelated or inactive reviewer grants: %j", (overrides) => {
    expect(mayRecordDecision(proposed, [grants[0], grant("reviewer", "reviewer", overrides)])).toBe(false);
  });

  it("rechecks the steward assignment when the decision is recorded", () => {
    expect(mayRecordDecision(proposed, [grant("steward", "steward", { disabled: true }), grants[1]])).toBe(false);
  });

  it("rejects self-review even with two grants, and rejects the affected scholar or disputed issuer", () => {
    for (const reviewer of ["steward", "scholar", "original-issuer"]) {
      expect(mayRecordDecision({ ...proposed, reviewer }, [...grants, grant(reviewer, "reviewer")])).toBe(false);
    }
    expect(mayRecordDecision({ ...proposed, proposer: "original-issuer" },
      [...grants, grant("original-issuer", "steward")])).toBe(false);
  });

  it.each<Partial<Review>>([
    { reviewedVersion: 1 }, { reauthenticated: false }, { responseWindowComplete: false },
    { evidenceRef: "" }, { reason: null }, { reason: "appeal_upheld" }, { standing: "withdrawn" },
  ])("does not authorize an incomplete or stale decision: %j", (overrides) => {
    expect(mayRecordDecision({ ...proposed, ...overrides }, grants)).toBe(false);
  });

  it("requires an uninvolved appeals reviewer and does not let them withdraw", () => {
    const appeal: Review = {
      ...proposed, action: "restore", standing: "withdrawn", reason: "appeal_upheld",
      reviewer: "appeals", originalDecisionActors: ["reviewer", "steward"],
    };
    expect(mayRecordDecision(appeal, grants)).toBe(true);
    expect(mayRecordDecision({ ...appeal, reviewer: "reviewer" },
      [...grants, grant("reviewer", "appeals_reviewer")])).toBe(false);
    expect(mayRecordDecision({ ...appeal, standing: "active" }, grants)).toBe(false);
    expect(mayRecordDecision({ ...proposed, reviewer: "appeals" }, grants)).toBe(false);
  });
});
