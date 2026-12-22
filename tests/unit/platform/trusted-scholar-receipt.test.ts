// @vitest-environment node
import { describe, expect, it } from "vitest";
import { scholarReceipt } from "@/scripts/qa/run-trusted-scholar.mjs";

const commit = "a".repeat(40);
const attempt = "isolated-fixture";
const names = [
  "registration", "verification", "login", "onboarding", "activation", "dashboard",
  "cross-role-denial", "profile-save", "logout", "return-login", "persistence",
  "career-export", "scholarships", "record-setup", "record-draft", "record-save",
  "recovery-mail", "recovery-expiry", "recovery-other-browser", "recovery-update",
  "auth-privacy", "session-timeout",
];
const steps = Object.fromEntries(names.map(name => [name, {
  status: name === "activation" ? "BLOCKED" : "PASS", detail: "private fixture detail",
}]));
const receipt = {commit, attempt, steps};
const check = (value: unknown) => scholarReceipt(value, commit, attempt);

describe("trusted Scholar browser evidence", () => {
  it("keeps pending activation visible and exposes only stage statuses", () => {
    const output = check(receipt);
    expect(output.complete).toBe(true);
    expect(output.steps.activation).toEqual({status:"BLOCKED"});
    expect(JSON.stringify(output)).not.toContain("private fixture detail");
  });
  it.each(names)("holds a missing %s stage", name => {
    const partial = {...steps};
    delete partial[name];
    expect(check({...receipt, steps:partial}).complete).toBe(false);
  });
  it.each(["BLOCKED","FAIL","NOT TESTED",null])("holds a nonpassing recovery result %s", status => {
    expect(check({...receipt, steps:{...steps,"recovery-update":{status}}}).complete).toBe(false);
  });
  it("rejects an activation claim without authority", () => {
    expect(check({...receipt, steps:{...steps,activation:{status:"PASS"}}}).complete).toBe(false);
  });
  it("rejects unexpected stages", () => {
    expect(check({...receipt, steps:{...steps,extra:{status:"PASS"}}}).complete).toBe(false);
  });
  it("discards stale, malformed and absent evidence", () => {
    for (const value of [null, {}, {commit,attempt,steps:[]}, {...receipt,commit:"b".repeat(40)},
      {...receipt,attempt:"previous-run"}]) {
      const result = check(value);
      expect(result.complete).toBe(false);
      expect(result.steps.registration.status).toBe("NOT TESTED");
    }
  });
});
