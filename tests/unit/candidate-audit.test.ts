// @vitest-environment node
import { describe, expect, it } from "vitest";
import { validateAudit } from "../../scripts/pbos/candidate-audit.mjs";

const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 };
const clean = { auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: counts } };

describe("candidate audit evidence", () => {
  it("accepts complete clean reports and complete advisory reports", () => {
    validateAudit(clean, 0);
    validateAudit({
      ...clean, vulnerabilities: { next: { name: "next", severity: "high" } },
      metadata: { vulnerabilities: { ...counts, high: 1, total: 1 } },
    }, 1);
  });

  it.each([
    { error: { code: "E503" } }, { ...clean, error: {} }, { ...clean, metadata: {} },
    { ...clean, vulnerabilities: [] }, { ...clean, vulnerabilities: { next: {} } },
    { ...clean, metadata: { vulnerabilities: { ...counts, high: 1 } } },
    { ...clean, metadata: { vulnerabilities: { ...counts, total: 1 } } },
  ])("stops on invalid registry evidence %#", report => {
    expect(() => validateAudit(report, 0)).toThrow();
  });

  it("refuses an unsuccessful audit that appears clean", () => {
    expect(() => validateAudit(clean, 1)).toThrow();
  });
});
