import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { VerifiedViewerContext } from "@/components/auth/verified-viewer";
import ActiveScholarContextSelector from "@/components/shell/ActiveScholarContextSelector";

const channel = vi.hoisted(() => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  return channel;
});
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { channel: () => channel, removeChannel: vi.fn() },
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  channel.on.mockClear();
  channel.subscribe.mockClear();
});

const scholar = { relationship_id: "one", display_name: "Fixture Scholar", relationship: "mentor" };
const present = () => Response.json({ available: [scholar], active: scholar });
const ready = () => channel.on.mock.calls.find(([kind]) => kind === "system")![2]({
  extension: "postgres_changes", status: "ok",
});
const absent = () => Response.json({ available: [], active: null });

it("hides identities on a foreground event and disregards superseded reads", async () => {
  const stale = Promise.withResolvers<Response>();
  const request = vi.fn().mockResolvedValueOnce(present()).mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(absent());
  vi.stubGlobal("fetch", request);
  render(<VerifiedViewerContext.Provider value="supporter-one"><ActiveScholarContextSelector /></VerifiedViewerContext.Provider>);
  expect(request).not.toHaveBeenCalled();

  await act(async () => ready());
  expect(request).not.toHaveBeenCalled();
  await act(async () => channel.subscribe.mock.calls[0][0]("SUBSCRIBED"));
  expect(await screen.findByRole("combobox")).toHaveProperty("value", "one");
  const [, event, invalidate] = channel.on.mock.calls[1];
  expect(event).toEqual({ event: "UPDATE", schema: "public", table: "support_context_invalidations", filter: "supporter_id=eq.supporter-one" });
  act(() => invalidate());
  expect(screen.queryByRole("combobox")).toBeNull();
  await act(async () => invalidate());
  await act(async () => stale.resolve(present()));
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("clears identity on connection loss and reauthorizes on reconnect", async () => {
  const request = vi.fn().mockResolvedValueOnce(present()).mockResolvedValueOnce(absent());
  vi.stubGlobal("fetch", request);
  render(<VerifiedViewerContext.Provider value="supporter-one"><ActiveScholarContextSelector /></VerifiedViewerContext.Provider>);
  const status = channel.subscribe.mock.calls[0][0];
  await act(async () => status("SUBSCRIBED"));
  expect(screen.queryByRole("combobox")).toBeNull();
  await act(async () => ready());
  expect(screen.getByRole("combobox")).toHaveProperty("value", "one");
  act(() => status("CHANNEL_ERROR"));
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => status("SUBSCRIBED"));
  expect(screen.queryByRole("combobox")).toBeNull();
  await act(async () => ready());
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("waits for the database stream and clears identities on a stream-only error", async () => {
  const request = vi.fn().mockResolvedValueOnce(present()).mockResolvedValueOnce(absent());
  vi.stubGlobal("fetch", request);
  render(<VerifiedViewerContext.Provider value="supporter-one"><ActiveScholarContextSelector /></VerifiedViewerContext.Provider>);
  const status = channel.subscribe.mock.calls[0][0];
  await act(async () => status("SUBSCRIBED"));
  expect(request).not.toHaveBeenCalled();
  const system = channel.on.mock.calls.find(([kind]) => kind === "system")![2];
  await act(async () => system({ extension: "broadcast", status: "ok" }));
  expect(request).not.toHaveBeenCalled();
  await act(async () => system({ extension: "postgres_changes", status: "ok" }));
  expect(screen.getByRole("combobox")).toBeTruthy();
  act(() => system({ extension: "postgres_changes", status: "error" }));
  expect(screen.queryByRole("combobox")).toBeNull();
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => system({ extension: "postgres_changes", status: "ok" }));
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("combobox")).toBeNull();
});
