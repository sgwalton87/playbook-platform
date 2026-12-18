import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CoursePage from "@/app/courses/[slug]/page";

const slug = "money-in-the-game";
const endpoint = "/api/learning/courses/" + slug;

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug }),
  usePathname: () => "/courses/" + slug,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("counts only trimmed reflection text before requesting lesson credit and reloading progress", async () => {
  const reflection = "I save for my goals."; // 20 characters
  const lesson = {
    module_key: "saving", position: 1, title: "Saving", duration_minutes: 10,
    module_type: "lesson", required: true, summary: "Plan your savings.", content: "Choose a goal.",
    completion_mode: "reflection", learning_objectives: [], interactions: [],
  };
  const course = { slug, title: "Money in the Game", pillar: "Finance" };
  const progress = { completed_at: "2026-01-05T12:00:00Z", reflection };
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ course, modules: [{ ...lesson, progress: null }] }))
    .mockResolvedValueOnce(Response.json({ outcome: { module_completed: true, course_completed: true } }))
    .mockResolvedValueOnce(Response.json({ course, modules: [{ ...lesson, progress }] }));
  vi.stubGlobal("fetch", request);

  render(<CoursePage />);
  const input = await screen.findByRole("textbox", { name: "Final reflection" });
  const complete = screen.getByRole("button", { name: "Complete module" });
  fireEvent.change(input, { target: { value: "  " + reflection.slice(0, -1) + "  " } });
  fireEvent.click(complete);
  expect(screen.getByRole("alert").textContent).toContain("at least 20 characters");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(endpoint, { cache: "no-store" });

  fireEvent.change(input, { target: { value: "  " + reflection + "  " } });
  fireEvent.click(complete);
  expect(await screen.findByText("Your reflection: " + reflection)).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(3);
  expect(request).toHaveBeenNthCalledWith(2, endpoint, expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ moduleKey: "saving", reflection });
  expect(request).toHaveBeenNthCalledWith(3, endpoint, { cache: "no-store" });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "Complete module" })).toBeNull();
});
