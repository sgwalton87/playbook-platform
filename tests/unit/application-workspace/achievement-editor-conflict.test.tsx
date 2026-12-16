import React from "react";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SavedAchievements from "@/components/playbook-record/SavedAchievements";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("requires a fresh, authorized read and a new confirmation after a competing achievement edit", async () => {
  const owner = "10000000-0000-4000-8000-000000000001";
  const sourceId = "20000000-0000-4000-8000-000000000002";
  const original = "2026-01-01T00:00:00Z";
  const updated = "2026-01-02T00:00:00Z";
  const page = (title: string, revision: string) => Response.json({
    version: 1, next: null,
    items: [{ sourceId, title, revision, category: "creative", description: null, savedAt: null }],
  });
  const read = vi.fn()
    .mockReturnValueOnce(page("Art", original))
    .mockReturnValueOnce(page("Art", original))
    .mockReturnValueOnce(page("Mural", updated))
    .mockReturnValueOnce(new Response(null, { status: 403 }))
    .mockReturnValueOnce(page("Mural", updated))
    .mockReturnValueOnce(page("School mural", "2026-01-03T00:00:00Z"));
  const patch = vi.fn()
    .mockReturnValueOnce(Response.json({ saved: true }))
    .mockReturnValueOnce(new Response(null, { status: 409 }))
    .mockReturnValueOnce(Response.json({ saved: true }));
  const fetcher = vi.fn(async (url: string, init: RequestInit) =>
    init.method === "PATCH" ? patch(JSON.parse(String(init.body))) : read());
  vi.stubGlobal("fetch", fetcher);

  const first = within(render(<SavedAchievements owner={owner} />).container);
  const second = within(render(<SavedAchievements owner={owner} />).container);
  for (const editor of [first, second]) {
    fireEvent.click(await editor.findByRole("button", { name: "Edit achievement" }));
  }
  fireEvent.change(first.getByLabelText("Achievement title"), { target: { value: "Mural" } });
  fireEvent.change(second.getByLabelText("Achievement title"), { target: { value: "Poster" } });
  fireEvent.click(first.getByText("Confirm edits"));
  await first.findByRole("heading", { name: "Mural" });
  fireEvent.click(second.getByText("Confirm edits"));
  expect((await second.findByRole("alert")).textContent).toContain("Reload before editing again");
  expect(second.getByDisplayValue("Poster")).toHaveProperty("disabled", true);
  expect(second.queryByRole("button", { name: /Retry|Confirm edits/ })).toBeNull();
  expect(patch).toHaveBeenCalledTimes(2);

  fireEvent.click(second.getByText("Reload list"));
  await second.findByRole("button", { name: "Try again" });
  expect(second.queryByRole("listitem")).toBeNull();
  expect(second.queryByDisplayValue("Poster")).toBeNull();
  fireEvent.click(second.getByText("Try again"));
  await second.findByRole("heading", { name: "Mural" });
  fireEvent.click(second.getByText("Edit achievement"));
  expect(second.getByLabelText("Achievement title")).toHaveProperty("value", "Mural");
  fireEvent.change(second.getByLabelText("Achievement title"), { target: { value: "School mural" } });
  expect(patch).toHaveBeenCalledTimes(2);
  fireEvent.click(second.getByText("Confirm edits"));
  await second.findByRole("heading", { name: "School mural" });

  const edits = patch.mock.calls.map(([edit]) => edit);
  expect(edits).toMatchObject([
    { id: sourceId, title: "Mural", revision: original, consent: true },
    { id: sourceId, title: "Poster", revision: original, consent: true },
    { id: sourceId, title: "School mural", revision: updated, consent: true },
  ]);
  for (const edit of edits) expect(edit.requestId).toMatch(/^[a-f0-9-]{36}$/i);
  expect(new Set(edits.map(edit => edit.requestId)).size).toBe(3);
  for (const [url, init] of fetcher.mock.calls) {
    expect(url).toBe("/api/record/achievements");
    expect(new Headers(init.headers).get("x-record-owner")).toBe(owner);
    if (init.method !== "PATCH") expect(init.cache).toBe("no-store");
  }
});
