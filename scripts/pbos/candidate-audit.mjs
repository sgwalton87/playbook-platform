import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const severities = ["info", "low", "moderate", "high", "critical"];
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function validateAudit(report, status) {
  const counts = report?.metadata?.vulnerabilities;
  const findings = report?.vulnerabilities;
  if (!record(report) || report.auditReportVersion !== 2 || "error" in report ||
      !record(findings) || !record(counts)) throw new Error("Missing npm audit v2 evidence");
  const entries = Object.entries(findings);
  for (const [name, finding] of entries) {
    if (!record(finding) || finding.name !== name || !severities.includes(finding.severity)) {
      throw new Error("Malformed npm audit finding");
    }
  }
  for (const level of severities) {
    const actual = entries.filter(([, finding]) => finding.severity === level).length;
    if (counts[level] !== actual) throw new Error("Inconsistent npm audit severity counts");
  }
  if (counts.total !== entries.length || status !== (entries.length ? 1 : 0)) {
    throw new Error("Inconsistent npm audit result or exit status");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  validateAudit(JSON.parse(readFileSync(process.argv[2], "utf8")), Number(process.argv[3]));
}
