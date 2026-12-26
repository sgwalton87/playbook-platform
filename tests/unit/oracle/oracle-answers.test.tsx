import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import StudioOraclePage from "@/app/studio/oracle/page";
import { askOracle } from "@/lib/oracle";

const biology = { name: "Biology", subject: "science", credits: 10, completed: true };
const english = { name: "English 9", subject: "english", credits: 10, completed: true };
const scholarship = "Which scholarships match this student?";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([
  [], [{ ...biology, completed: false }], [{ ...biology, in_progress: true }],
  [{ ...biology, passed: false }], [{ ...biology, name: "Uncatalogued elective" }],
].map(courses => ({ courses })))("never counts an opportunity's base weight as a course match %#", ({ courses }) => {
  const result = askOracle({ question: scholarship, courses });
  expect(result.evidence).toEqual([]);
  expect(result.answer).not.toMatch(/%|found [1-9]/i);
  expect(result.answer).toMatch(/cannot|couldn’t|could not|no matched/i);
});

it("shows scholarship pathways only, with a course and reason for each", () => {
  const result = askOracle({ question: scholarship, courses: [biology, biology] });
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toMatch(/STEM Scholarship Readiness/);
  expect(result.evidence[0]).toMatch(/Biology/);
  expect(result.evidence[0]).toMatch(/scientific thinking|research/i);
  expect(result.answer).not.toContain("%");
  expect(result.answer).toMatch(/eligibility/);
  expect(result.nextActions).not.toContain("Save top matches");
});

it("does not present scholarship and career examples as mentors", () => {
  const result = askOracle({ question: "Mentor opportunities?", courses: [biology] });
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toContain("Mentor");
});

it("keeps matches specific to the named course", () => {
  const result = askOracle({ question: "What opportunities did Biology unlock?", courses: [biology, english] });
  expect(result.evidence.length).toBeGreaterThan(0);
  expect(result.evidence.every(item => item.includes("Biology"))).toBe(true);
  expect(result.evidence.join(" ")).not.toContain("Writing and Leadership");
  expect(askOracle({ question: "Scholarships from Biology?", courses: [english] }).evidence).toEqual([]);
});

it.each([[], [{ ...biology, credits: null }], [{ ...biology, credits: -1 }]].map(courses => ({ courses })))(
  "does not turn incomplete course data into progress percentages %#", ({ courses }) => {
    const result = askOracle({ question: "What is my transcript progress?", courses });
    expect(result.answer).not.toMatch(/%|null|NaN/);
    expect(result.answer).toMatch(/missing|cannot|couldn’t|not enough|unavailable/i);
  },
);

it("distinguishes measured zero credits from missing grades and categories", () => {
  const result = askOracle({ question: "Review my courses", courses: [{ ...biology, credits: 0 }] });
  expect(result.answer).toMatch(/0 credits/);
  expect(result.answer).not.toMatch(/readiness is 0%|a-g progress is 0%/i);
});

it("makes the local source and uncertainty visible and keeps the question off the network", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<StudioOraclePage />);
  expect(screen.getByText(/STEM Scholarship Readiness/)).toBeTruthy();
  expect(screen.getByText(/eligibility/)).toBeTruthy();
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "My DSR" } });
  expect(screen.queryByText(/STEM Scholarship Readiness/)).toBeNull();
  expect(screen.getByRole("link", { name: /my own Digital Scholar Record/i }).getAttribute("href")).toBe("/record");
  fireEvent.change(input, { target: { value: "Trust score?" } });
  expect(screen.getByText(/78%/)).toBeTruthy();
  expect(screen.getByText(/demo trust score/i)).toBeTruthy();
  fireEvent.change(input, { target: { value: "What is my flight number?" } });
  expect(screen.queryByText(/78%/)).toBeNull();
  expect(screen.queryByRole("link", { name: /my own Digital Scholar Record/i })).toBeNull();
  expect(screen.getByRole("link", { name: /ask playbook/i }).getAttribute("href")).toBe("/home");
  expect(fetch).not.toHaveBeenCalled();
});
