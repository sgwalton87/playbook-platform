import { describe, expect, it } from "vitest";
import { checkCourseSurveyCoverage } from "../../../lib/money-lab/course-survey-coverage";

const item = {
  id: "next-step-confidence", contextId: "budget-skill-v1", prompt: "How confident are you making a simple budget?",
  choices: [{ id: "not-yet", label: "Not yet confident" }, { id: "confident", label: "Confident" }],
};

function fixture() {
  const before = { id: "course-intake", version: 1, phase: "before" as const, comparableItems: [item] };
  const after = { id: "course-feedback", version: 2, phase: "after" as const, comparableItems: [item] };
  return {
    catalog: { revision: "synthetic-release-1", complete: true, expectedPublishedCount: 1, courses: [
      { slug: "example-course", status: "published" }, { slug: "preview-course", status: "coming_soon" },
    ] },
    currentSurveys: [before, after],
    mappings: [{ courseSlug: "example-course", before, after, outcomes: {
      kind: "gain" as const, matchedItemId: item.id, contextId: item.contextId,
    } }],
  };
}

describe("before/after course survey coverage", () => {
  it("validates a complete snapshot and requires a mapping for any newly published course", () => {
    const input = fixture();
    expect(checkCourseSurveyCoverage(input)).toMatchObject({ ok: true, publishedCount: 1, issues: [] });
    input.catalog.courses[1].status = "published";
    input.catalog.expectedPublishedCount = 2;
    expect(checkCourseSurveyCoverage(input).issues).toEqual([{ code: "missing-mapping", courseSlug: "preview-course" }]);
    input.mappings.push({ ...input.mappings[0], courseSlug: "preview-course" });
    expect(checkCourseSurveyCoverage(input).ok).toBe(true);
  });

  it("rejects an incomplete or empty catalog instead of certifying nothing", () => {
    const input = fixture();
    expect(checkCourseSurveyCoverage({ ...input, catalog: {
      ...input.catalog, complete: false, courses: [],
    } }).issues.map(i => i.code)).toEqual(["catalog-incomplete", "catalog-count-mismatch"]);
    expect(checkCourseSurveyCoverage({ ...input, catalog: {
      ...input.catalog, expectedPublishedCount: 0, courses: [],
    } }).ok).toBe(false);
  });

  it("rejects contradictory course or current-version records and duplicate mappings", () => {
    const input = fixture();
    input.catalog.courses.push({ slug: "example-course", status: "coming_soon" });
    input.currentSurveys.push({ ...input.currentSurveys[1], version: 3 });
    input.mappings.push(input.mappings[0]);
    expect(checkCourseSurveyCoverage(input).issues.map(i => i.code)).toEqual([
      "duplicate-course", "duplicate-current-survey", "duplicate-mapping",
    ]);
  });

  it("rejects swaps and stale versions; separate metrics still require both versions", () => {
    const input = fixture();
    expect(checkCourseSurveyCoverage({ ...input, mappings: [{
      ...input.mappings[0], before: input.mappings[0].after, after: { id: "course-feedback", version: 1 },
      outcomes: { kind: "separate" },
    }] }).issues.map(i => i.code)).toEqual(["invalid-before", "invalid-after"]);
  });

  it("requires exactly matching wording, item ID, context and ordered choices for gain", () => {
    for (const altered of [
      { ...item, id: "other" }, { ...item, contextId: "different-context" },
      { ...item, prompt: "How useful was the class?" }, { ...item, choices: [...item.choices].reverse() },
      { ...item, choices: [item.choices[0], { ...item.choices[1], label: "Mastered" }] },
    ]) {
      const input = fixture();
      input.currentSurveys[1].comparableItems = [altered];
      expect(checkCourseSurveyCoverage(input).issues).toEqual([
        { code: "invalid-gain-pair", courseSlug: "example-course" },
      ]);
      expect(checkCourseSurveyCoverage({ ...input, mappings: [{
        ...input.mappings[0], outcomes: { kind: "separate" },
      }] }).ok).toBe(true);
    }
  });
});
