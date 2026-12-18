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
