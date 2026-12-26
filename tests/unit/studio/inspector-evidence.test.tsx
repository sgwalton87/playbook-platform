import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import StudioInspectorPage from "@/app/studio/inspector/page";
import { generateDemoLearner, inspectLearnerIntelligence } from "@/lib/studio/tools";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([[], [{ name: "Uncatalogued class", credits: 10, completed: true }],
  [{ name: "Biology", completed: true, passed: false }], [{ name: "Biology", completed: false }]]
  .map(courses => ({ courses })))("does not count suggestions as supported matches %#", ({ courses }) => {
    const stages = inspectLearnerIntelligence(courses);
    expect(stages).toHaveLength(6);
    for (const name of ["Oracle", "Opportunity Graph", "Compass"]) {
      expect(stages.find(item => item.stage === name)?.status).toBe("Needs evidence");
    }
    expect(stages.map(item => item.output).join(" ")).not.toMatch(/%|NaN|undefined|STEM Scholarship/);
  });

it("does not substitute the default demo score for missing trust", () => {
  const courses = generateDemoLearner().courses;
  const status = (trust?: number) => inspectLearnerIntelligence(courses, trust).find(s => s.stage === "Compass");
  expect(status()?.output).toMatch(/trust/i);
  expect(status(Number.NaN)?.output).toMatch(/trust/i);
  expect(status(0)?.output).not.toMatch(/missing trust/i);
  expect(status(0)?.output).not.toEqual(status()?.output);
});

it("lets an operator compare the example with no courses and reach the answer sources", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<StudioInspectorPage />);
  expect(screen.getByText(/fictional/i)).toBeTruthy();
  expect(screen.getByText(/STEM Scholarship Readiness/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /open.*oracle/i }).getAttribute("href")).toBe("/studio/oracle");
  fireEvent.click(screen.getByRole("button", { name: "No courses" }));
  expect(screen.queryByText(/STEM Scholarship Readiness/)).toBeNull();
  expect(screen.getAllByText("Needs evidence")).toHaveLength(6);
  fireEvent.click(screen.getByRole("button", { name: "Sample courses" }));
  expect(screen.getByText(/STEM Scholarship Readiness/)).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
});
