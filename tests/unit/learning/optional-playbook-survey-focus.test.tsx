import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OptionalPlaybookSurvey } from "../../../components/learning/OptionalPlaybookSurvey";
afterEach(cleanup);
function mount(onSubmit = async () => {}) {
 render(<main><button>Previous step</button>
  <OptionalPlaybookSurvey surveyId="grade-school" version={1} onSubmit={onSubmit} onSkip={vi.fn()} />
  <button>Continue lesson</button></main>);
}
describe("optional survey focus handoff (synthetic DOM)", () => {
 it("retains a local focus anchor when skip removes the form", () => {
  mount();
  const skip=screen.getByRole("button",{name:"Skip survey"});
  skip.focus(); expect(document.activeElement).toBe(skip);
  fireEvent.click(skip);
  const status=screen.getByRole("status");
  expect(status.textContent).toBe("Survey skipped.");
  expect(document.activeElement).toBe(status);
 });
 it("restores focus to the submit button for retry when transmission fails", async () => {
  let reject!: (error: Error) => void;
  mount(() => new Promise<void>((_resolve, fail) => { reject=fail; }));
  const submit=screen.getByRole("button",{name:"Submit survey"});
  submit.focus(); expect(document.activeElement).toBe(submit);
  fireEvent.submit(screen.getByRole("form"));
  // Model a browser that blurs a button when it becomes disabled.
  const outside=screen.getByRole("button",{name:"Previous step"});
  outside.focus(); outside.blur();
  expect(document.activeElement).toBe(document.body);
  await act(async()=>reject(new Error("Synthetic unavailable")));
  expect(screen.getByRole("alert").textContent).toContain("still here");
  expect(document.activeElement).toBe(submit);
 });
 it("does not steal focus on a retryable error after a learner moves on", async () => {
  let reject!: (error: Error) => void;
  mount(() => new Promise<void>((_resolve, fail) => { reject=fail; }));
  screen.getByRole("button",{name:"Submit survey"}).focus();
  fireEvent.submit(screen.getByRole("form"));
  const next=screen.getByRole("button",{name:"Continue lesson"});
  next.focus();
  await act(async()=>reject(new Error("Synthetic unavailable")));
  expect(screen.getByRole("alert").textContent).toContain("still here");
  expect(document.activeElement).toBe(next);
 });
 it("does not steal focus after a learner moves to the next control while sending", async () => {
  let resolve!: () => void;
  mount(() => new Promise<void>((ok) => { resolve=ok; }));
  fireEvent.submit(screen.getByRole("form"));
  const next=screen.getByRole("button",{name:"Continue lesson"});
  next.focus();
  await act(async()=>resolve());
  expect(screen.getByRole("status").textContent).toContain("Thanks");
  expect(document.activeElement).toBe(next);
 });
 it("retains a local focus anchor when successful submission removes the form", async () => {
  let resolve!: () => void;
  mount(() => new Promise<void>((ok) => { resolve=ok; }));
  const submit=screen.getByRole("button",{name:"Submit survey"});
  submit.focus(); fireEvent.submit(screen.getByRole("form"));
  await act(async()=>resolve());
  const status=screen.getByRole("status");
  expect(status.textContent).toContain("Thanks");
  expect(document.activeElement).toBe(status);
 });
});
