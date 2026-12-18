import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MentorConnectPage from "@/app/mentor-connect/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("explains exact expertise matches and preserves the filter when a search has no matching profiles", async () => {
  const matching = { id: "1", role: "mentor", display_name: "River", expertise: ["Design"] };
  const partial = { id: "2", role: "mentor", display_name: "Ash", expertise: ["Game Design"] };
  const unlisted = { id: "3", role: "mentor", display_name: "Oak", expertise: null };
  const fetchDirectory = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ mentors: [matching, partial, unlisted] }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ mentors: [partial] }) });
  vi.stubGlobal("fetch", fetchDirectory);

  render(<MentorConnectPage />);
  await screen.findByText("River");
  expect(screen.getAllByText("Availability not listed")).toHaveLength(3);

  const filter = screen.getByRole("combobox", { name: "Published expertise" });
  expect(within(filter).getAllByRole("option").map((option) => option.textContent))
    .toEqual(["Any expertise", "Design", "Game Design"]);
  fireEvent.change(filter, { target: { value: "Design" } });

  expect(screen.getByText("Published expertise matches: Design")).toBeTruthy();
  expect(screen.getAllByText("Availability not listed")).toHaveLength(1);
  expect(screen.queryByText("Ash")).toBeNull();
  expect(screen.queryByText("Oak")).toBeNull();

  fireEvent.change(screen.getByRole("textbox", { name: "Search directory" }), { target: { value: "Ash" } });
  await screen.findByText("No supporters match your filters.");
  expect((filter as HTMLSelectElement).value).toBe("Design");
  expect(screen.queryByText("River")).toBeNull();
  expect(screen.queryByText("Ash")).toBeNull();
});

it("lets a searchable profile owner save capacity and refreshes the result list", async () => {
  const owner = {
    id: "1", role: "mentor", display_name: "River", expertise: ["Design"], mentor_availability: "open",
  };
  const fetchDirectory = vi.fn()
    .mockResolvedValueOnce({
      ok: true, json: async () => ({ mentors: [owner], ownProfile: { mentor_availability: "open" } }),
    })
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({
      ok: true, json: async () => ({ mentors: [], ownProfile: { mentor_availability: "at_capacity" } }),
    });
  vi.stubGlobal("fetch", fetchDirectory);

  render(<MentorConnectPage />);
  await screen.findByText("River");
  const availability = screen.getByRole<HTMLSelectElement>("combobox", { name: "My availability" });
  expect(availability.value).toBe("open");
  fireEvent.change(availability, { target: { value: "at_capacity" } });
  await screen.findByText("Availability saved.");
  await screen.findByText("No supporters match your filters.");
  expect(availability.value).toBe("at_capacity");
  expect(screen.queryByText("River")).toBeNull();
  expect(fetchDirectory).toHaveBeenNthCalledWith(2, "/api/mentor-directory", expect.objectContaining({
    method: "PATCH", body: JSON.stringify({ availability: "at_capacity" }),
  }));
});

it("requires every chosen goal and the exact modality without sending search choices", async () => {
  const mentors = [
    { id: "1", role: "mentor", display_name: "River", mentor_goals: ["academic_planning", "career_exploration"], mentor_modalities: ["virtual"] },
    { id: "2", role: "mentor", display_name: "Ash", mentor_goals: ["academic_planning"], mentor_modalities: ["virtual"] },
    { id: "3", role: "mentor", display_name: "Lake", mentor_goals: ["academic_planning", "career_exploration"], mentor_modalities: ["in_person"] },
    { id: "4", role: "mentor", display_name: "Oak", mentor_goals: [], mentor_modalities: [] },
  ];
  const search = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ mentors }) });
  vi.stubGlobal("fetch", search);

  render(<MentorConnectPage />);
  await screen.findByText("River");
  expect(screen.getByText("Goals not listed")).toBeTruthy();
  expect(screen.getByText("Modality not listed")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Academic planning" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Career exploration" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Meeting modality" }), { target: { value: "virtual" } });
  expect(screen.getByText("River")).toBeTruthy();
  expect(screen.queryByText("Ash")).toBeNull();
  expect(screen.queryByText("Lake")).toBeNull();
  expect(screen.queryByText("Oak")).toBeNull();
  expect(screen.getByText("Published goals match: Academic planning, Career exploration")).toBeTruthy();
  expect(screen.getByText("Published modality matches: Virtual")).toBeTruthy();
  expect(search).toHaveBeenCalledTimes(1);
});

it("publishes fit only after an explicit save by the directory owner", async () => {
  const owner = { id: "owner", mentor_availability: null, mentor_goals: [], mentor_modalities: [] };
  const search = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ mentors: [], ownProfile: owner }) })
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ mentors: [], ownProfile: owner }) });
  vi.stubGlobal("fetch", search);

  render(<MentorConnectPage />);
  await screen.findByRole("heading", { name: "Goals and meeting modality" });
  const goals = screen.getByRole("group", { name: "Goals I support" });
  const modalities = screen.getByRole("group", { name: "Modalities I offer" });
  fireEvent.click(within(goals).getByRole("checkbox", { name: "Academic planning" }));
  fireEvent.click(within(modalities).getByRole("checkbox", { name: "Virtual" }));
  expect(search).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Save published mentor fit" }));
  await screen.findByText("Mentor fit saved.");
  expect(search).toHaveBeenNthCalledWith(2, "/api/mentor-directory", expect.objectContaining({
    method: "PATCH", body: JSON.stringify({ fit: { goals: ["academic_planning"], modalities: ["virtual"] } }),
  }));
});

it("identifies an existing supporter and provides a safe next step when results are empty", async () => {
  const search = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({
      mentors: [{ id: "1", display_name: "River", role: "mentor", trustedSupporter: true }],
    }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ mentors: [] }) });
  vi.stubGlobal("fetch", search);
  render(<MentorConnectPage />);
  await screen.findByText("In your support network");
  expect(screen.getByRole("link", { name: "Open Support Network" }).getAttribute("href")).toBe("/support-network");
  expect(screen.queryByRole("link", { name: "Request Connection" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Search directory" }), { target: { value: "missing" } });
  expect((await screen.findByRole("link", { name: "Review my support network" })).getAttribute("href")).toBe("/support-network");
});
