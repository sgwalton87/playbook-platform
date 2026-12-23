// @vitest-environment node
import { expect, it } from "vitest";
import { verifyReport } from "../../../scripts/qa/verify-ci-report.mjs";

function report() {
  const file = (name, title) => ({ name, status: "passed", assertionResults: [{ title, status: "passed" }] });
  return {
    success: true, numTotalTests: 2, numPassedTests: 2, numPendingTests: 0,
    numFailedTests: 0, numTodoTests: 0, numFailedTestSuites: 0, numPendingTestSuites: 0,
    testResults: [
      file("tests/other.test.ts", "other"),
      file("/fixture/tests/unit/compass/evidence-integrated.test.ts",
        "checks current evidence from Compass after an issuer withdraws it"),
    ],
  };
}

it("reconciles the detailed results with the totals", () => {
  expect(verifyReport(report())).toBe(2);
});

for (const [reason, change] of [
  ["empty suite", r => { r.testResults = []; }],
  ["pending", r => { r.numPendingTests = 1; }],
  ["todo", r => { r.numTodoTests = 1; }],
  ["failed suite", r => { r.numFailedTestSuites = 1; }],
  ["hidden skip", r => { r.testResults[1].assertionResults[0].status = "skipped"; }],
  ["wrong case", r => { r.testResults[1].assertionResults[0].title = "other"; }],
  ["duplicate file", r => { r.testResults[0] = r.testResults[1]; }],
  ["inflated totals", r => { r.numTotalTests = r.numPassedTests = 3; }],
]) {
  it("rejects " + reason, () => {
    const sample = report();
    change(sample);
    expect(() => verifyReport(sample)).toThrow();
  });
}
