import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getPlaybookSurvey, listPlaybookSurveys, validatePlaybookSurveyAnswers } from "../../../lib/money-lab/playbook-surveys";

describe("Playbook survey catalog", () => {
  it("pins instrument versions, phase, and standalone copy", () => {
    const catalog = listPlaybookSurveys();
    expect(catalog.map(s => [s.id, s.version, s.phase])).toEqual([
      ["grade-school", 1, "baseline"], ["transition-age-youth", 1, "baseline"],
      ["adults", 1, "baseline"], ["retirement", 1, "baseline"], ["post-feedback", 1, "post"],
    ]);
    // Hash the exact ordered transcriptions approved for parity, not private Forms URLs.
    const serialize = catalog.map(s => [s.title, s.questions.map(q => [
      q.prompt, q.kind === "dropdown" ? q.choices.map(c => c.label) : null,
    ])]);
    expect(createHash("sha256").update(JSON.stringify(serialize)).digest("hex")).toBe("c076a97f9e59061d6a6bf5f5fa722e5c6cc3e63840a90478b46096bfff4c45cd");
  });

  it("allows optional responses and exactly one final paragraph per instrument", () => {
    for (const s of listPlaybookSurveys()) {
      expect(s.questions).toHaveLength(7);
      expect(new Set(s.questions.map(q => q.id)).size).toBe(7);
      expect(s.questions.every(q => q.required === false)).toBe(true);
      expect(s.questions.filter(q => q.kind === "paragraph")).toEqual([s.questions.at(-1)]);
      expect(validatePlaybookSurveyAnswers(s.id, s.version, {})).toBe(true);
      expect(Object.isFrozen(s.questions)).toBe(true);
    }
  });

  it("accepts only current question IDs and an explicit catalog version", () => {
    expect(getPlaybookSurvey("grade-school", 2)).toBeUndefined();
    expect(validatePlaybookSurveyAnswers("grade-school", 2, {})).toBe(false);
    expect(validatePlaybookSurveyAnswers("grade-school", 1, { confidence: "choice-1" })).toBe(true);
    expect(validatePlaybookSurveyAnswers("grade-school", 1, { confidence: "Made-up choice" })).toBe(false);
    expect(validatePlaybookSurveyAnswers("grade-school", 1, { email: "test@example.test" })).toBe(false);
    expect(validatePlaybookSurveyAnswers("grade-school", 1, { reflection: "a".repeat(1001) })).toBe(false);
    expect(validatePlaybookSurveyAnswers("post-feedback", 1, { "grade-band": "choice-1" })).toBe(false);
    expect(validatePlaybookSurveyAnswers("adults", 1, new Map())).toBe(false);
  });
});
