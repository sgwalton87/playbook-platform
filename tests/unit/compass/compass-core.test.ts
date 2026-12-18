import { describe, expect, it } from "vitest";
import { buildCompassReport } from "@/lib/compass";

describe("Compass Core", () => {
  it("builds an explainable Compass report", () => {
    const report = buildCompassReport({
      trustScore: 70,
      courses: [
        { name: "Biology", subject: "science", credits: 10, grade: "A", completed: true },
        { name: "Algebra II", subject: "math", credits: 10, grade: "B", completed: true },
      ],
    });

    expect(report.score).toBeGreaterThan(0);
    expect(report.recommendations.length).toBeGreaterThan(0);
    expect(report.nextActions.length).toBeGreaterThan(0);
  });
});

it("preserves measured zero and qualifies missing trust", () => {
  const courses = [{ name: "Biology", subject: "science", credits: 10, completed: true }];
  const measured = buildCompassReport({ courses, trustScore: 0 });
  const missing = buildCompassReport({ courses });
  const forty = buildCompassReport({ courses, trustScore: 40 });
  expect(measured.provisional).toBe(false);
  expect(measured.missingInputs).toEqual([]);
  expect(measured.score).toBeLessThan(forty.score);
  expect(missing.provisional).toBe(true);
  expect(missing.missingInputs).toEqual(["Trust and verification evidence"]);
  expect(missing.summary).toMatch(/Preliminary guidance/);
  expect(buildCompassReport({ courses, trustScore: NaN })).toEqual(missing);
});
