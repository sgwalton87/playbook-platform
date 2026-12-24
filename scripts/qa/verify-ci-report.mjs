import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const compass = "tests/unit/compass/evidence-integrated.test.ts";
const journey = "checks current evidence from Compass after an issuer withdraws it";

export function verifyReport(report) {
  const files = report.testResults;
  if (report.success !== true || !Array.isArray(files) || files.length < 2 ||
      !Number.isSafeInteger(report.numTotalTests) || report.numTotalTests < 2 ||
      report.numPassedTests !== report.numTotalTests ||
      report.numPendingTests !== 0 || report.numFailedTests !== 0 ||
      report.numTodoTests !== 0 || report.numFailedTestSuites !== 0 ||
      report.numPendingTestSuites !== 0) {
    throw new Error("T02 requires a successful test report without skips or pending cases.");
  }
  let passed = 0;
  let withdrawals = 0;
  const seen = new Set();
  for (const file of files) {
    if (typeof file.name !== "string" || !file.name || seen.has(file.name) ||
        file.status !== "passed" || !Array.isArray(file.assertionResults) ||
        file.assertionResults.length === 0) {
      throw new Error("Missing, repeated or unsuccessful test file.");
    }
    seen.add(file.name);
    for (const test of file.assertionResults) {
      if (test.status !== "passed") throw new Error("Incomplete assertion in test report.");
      if ((file.name === compass || file.name.endsWith("/" + compass)) &&
          test.title === journey) withdrawals++;
      passed++;
    }
  }
  if (passed !== report.numPassedTests || withdrawals !== 1) {
    throw new Error("Test totals disagree or the Compass withdrawal case is missing or repeated.");
  }
  return passed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const passed = verifyReport(JSON.parse(readFileSync(process.argv[2], "utf8")));
  console.log(`T02 local suite: ${passed} passed, 0 skipped, Compass withdrawal observed`);
}
