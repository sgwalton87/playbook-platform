import React from "react";
import { existsSync, readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CourseCover, CourseExample, LessonRecall, exampleFor } from "@/components/learning/CourseMedia";
import examples from "@/components/learning/examples.json";

it.each(Object.entries(examples))("provides local media and safe practice for %s", (slug, example) => {
  const request = vi.spyOn(globalThis, "fetch");
  try {
    const { container } = render(<><CourseCover slug={slug} /><CourseExample slug={slug} /></>);
    const base = "/learning/" + example.key;
    for (const extension of [".webp", "-poster.webp", ".mp4", ".vtt"]) {
      expect(existsSync("public" + base + extension)).toBe(true);
    }
    expect(container.querySelector("img")?.src).toBe(location.origin + base + ".webp");
    const video = container.querySelector("video")!;
    expect(video.getAttribute("poster")).toBe(base + "-poster.webp");
    expect(video.autoplay).toBe(false);
    expect(video.controls).toBe(true);
    expect(video.getAttribute("src")).toBe(base + ".mp4");
    const captions = readFileSync("public" + base + ".vtt", "utf8");
    for (const line of example.narration) expect(captions).toContain(line);
    expect(screen.getByText(example.narration.join(" "))).toBeTruthy();
    video.muted = true;
    const play = vi.spyOn(video, "play").mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: /Play with sound/ }));
    expect(video.muted).toBe(false);
    expect(play).toHaveBeenCalledOnce();
    fireEvent.playing(video);
    expect(screen.getByRole("button", {name: "Pause video"})).toBeTruthy();
    const buttons = example.choices.map(name => screen.getByRole("button", {name}));
    fireEvent.click(buttons[1 - example.right]);
    expect(screen.getByRole("status").textContent).toContain("Try again");
    fireEvent.click(buttons[example.right]);
    expect(screen.getByRole("status").textContent).toContain("That's right");
    fireEvent.error(video);
    expect(container.querySelector("details")?.open).toBe(true);
    expect(screen.getAllByRole("listitem").map(li => li.textContent)).toEqual(example.steps);
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});

it("does not request missing artwork or guess a quiz for another course", () => {
  expect(exampleFor("constructor")).toBeUndefined();
  const { container } = render(<CourseCover slug="college-application-playbook" />);
  fireEvent.error(container.querySelector("img")!);
  expect(container.querySelector("img")).toBeNull();
});

it("matches course goals, offers a hint and skips ambiguous examples", () => {
  const lesson = { title: "Travel", position: 1, summary: "Compare time zones" };
  const other = { title: "Money", position: 2, summary: "Make a budget" };
  const { rerender } = render(<LessonRecall lesson={lesson} lessons={[lesson, other]} />);
  fireEvent.click(screen.getByText(/Quick practice/));
  fireEvent.click(screen.getByText("Money"));
  fireEvent.click(screen.getByText("Show hint"));
  expect(screen.getByText(/Make a budget/)).toBeTruthy();
  fireEvent.click(screen.getByText("Travel"));
  expect(screen.getByRole("status").textContent).toContain("You got it");
  rerender(<LessonRecall lesson={lesson} lessons={[lesson, { ...other, summary: lesson.summary }]} />);
  expect(screen.queryByText(/Quick practice/)).toBeNull();
});
