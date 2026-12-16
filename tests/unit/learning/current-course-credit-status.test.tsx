import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CoursePage from "@/app/courses/[slug]/page";

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "money-in-the-game" }),
  usePathname: () => "/courses/money-in-the-game",
}));

const budget = {
  module_key: "budget", position: 1, title: "Budgeting", duration_minutes: 10,
  module_type: "lesson", required: true, summary: "Plan your spending.", content: "Make a budget.",
  completion_mode: "acknowledge", learning_objectives: [], interactions: [],
  progress: { completed_at: "2026-01-05T12:00:00Z", reflection: null },
};
const saving = {
  ...budget, module_key: "saving", position: 2, title: "Saving", summary: "Plan your savings.",
  content: "Choose a savings goal.", progress: null,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openCourse(modules: (typeof budget | typeof saving)[]) {
  const request = vi.fn().mockResolvedValue(Response.json({
    course: { slug: "money-in-the-game", title: "Money in the Game", pillar: "Finance" },
    modules,
    credential: { id: "prior", credential_name: "Finance certificate", issued_at: "2026-01-05T12:00:00Z" },
  }));
  vi.stubGlobal("fetch", request);
  const view = render(<CoursePage />);
  await screen.findByText("Finance certificate");
  expect(screen.getByRole("link", { name: "View my certificates" }).getAttribute("href")).toBe("/certificates");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("/api/learning/courses/money-in-the-game", { cache: "no-store" });
  return view;
}

it("keeps the credential and earlier credit without claiming a newly required lesson is complete", async () => {
  const original = await openCourse([budget]);
  expect(screen.getByText("Course complete. Credential issued.")).toBeTruthy();
  original.unmount();

  await openCourse([budget, saving]);
  expect(screen.queryByText(/course complete/i)).toBeNull();
  expect(screen.getByText("1/2")).toBeTruthy();
  expect(screen.getByText("Completed")).toBeTruthy();
  expect(screen.getByText("Choose a savings goal.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Complete module" })).toBeTruthy();
  expect(screen.getByText(/unfinished lessons/i).getAttribute("role")).toBe("status");
});

it("does not infer completion from a credential when no required lessons are listed", async () => {
  await openCourse([]);
  expect(screen.queryByText(/course complete/i)).toBeNull();
  expect(screen.getByText("0/0")).toBeTruthy();
  expect(screen.getByText(/no required lessons/i).getAttribute("role")).toBe("status");
});
