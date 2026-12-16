import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ActiveScholarContextSelector from "@/components/shell/ActiveScholarContextSelector";

const scholar = { relationship_id: "r1", display_name: "Fixture Scholar", relationship: "mentor" };
const granted = () => Response.json({ active: scholar, available: [scholar] });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("hides the current name and options while checking focus and ignores late reads", async () => {
  const late = Promise.withResolvers<Response>();
  const request = vi.fn().mockResolvedValueOnce(granted()).mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(Response.json({ active: null, available: [] }));
  vi.stubGlobal("fetch", request);
  render(<ActiveScholarContextSelector />);
  await screen.findByRole("combobox");
  fireEvent.focus(window);
  expect(screen.queryByText(/Fixture Scholar/)).toBeNull();
  await act(async () => { fireEvent(document, new Event("visibilitychange")); });
  await act(async () => late.resolve(granted()));
  expect(request).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("does not announce or restore a late selection after a failed reconnect", async () => {
  const post = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(granted()).mockReturnValueOnce(post.promise)
    .mockRejectedValueOnce(new Error("offline")));
  const listener = vi.fn();
  window.addEventListener("playbook:active-scholar-context", listener);
  try {
    render(<ActiveScholarContextSelector />);
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "" } });
    await act(async () => { fireEvent(window, new Event("online")); });
    await act(async () => post.resolve(granted()));
    expect(listener).not.toHaveBeenCalled();
    expect(screen.queryByText(/Fixture Scholar/)).toBeNull();
  } finally {
    window.removeEventListener("playbook:active-scholar-context", listener);
  }
});

it("discards the compact title if a refresh denies access", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(granted()).mockResolvedValueOnce(new Response(null, { status: 403 })));
  render(<ActiveScholarContextSelector compact />);
  await screen.findByTitle(/Fixture Scholar/);
  await act(async () => { fireEvent.focus(window); });
  expect(screen.queryByTitle(/Fixture Scholar/)).toBeNull();
});
