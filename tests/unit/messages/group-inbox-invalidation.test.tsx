import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import InboxV2 from "@/components/messages/InboxV2";
import { VerifiedViewerContext } from "@/components/auth/verified-viewer";

const subscription = vi.hoisted(() => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  return channel;
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { channel: () => subscription, removeChannel: vi.fn() },
}));
vi.mock("@/components/ui", () => ({
  PlaybookHero: () => null,
  PlaybookPage: ({ children }: React.PropsWithChildren) => <main>{children}</main>,
  PlaybookPill: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  subscription.on.mockClear();
  subscription.subscribe.mockClear();
});

function contents(...bodies: string[]) {
  return Response.json({ conversations: [{
    id: "group-conversation",
    group: { id: "synthetic-cohort", name: "Synthetic cohort" },
    unreadCount: 0,
    messages: bodies.map(body => ({
      id: body, sender_id: body, body, delivery_state: "DELIVERED",
      moderation_state: "VISIBLE", created_at: "2026-12-17T12:00:00Z",
    })),
  }] });
}

it("clears rendered group content on an owner-only invalidation and discards a superseded response", async () => {
  const stale = Promise.withResolvers<Response>();
  const group = vi.fn().mockResolvedValueOnce(contents("Peer fixture", "Unaffected member"))
    .mockReturnValueOnce(stale.promise).mockResolvedValueOnce(contents("Unaffected member"));
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (input === "/api/groups/messages") return group();
    return Response.json({ conversations: [] });
  }));

  render(<VerifiedViewerContext.Provider value="viewer"><InboxV2 /></VerifiedViewerContext.Provider>);
  expect(group).not.toHaveBeenCalled();
  const setStatus = subscription.subscribe.mock.calls[0][0];
  await act(async () => streamStatus("ok"));
  expect(group).not.toHaveBeenCalled();
  await act(async () => setStatus("SUBSCRIBED"));
  await screen.findByText("Peer fixture");

  const [, filter, invalidate] = subscription.on.mock.calls[1];
  expect(filter).toEqual({ event: "UPDATE", schema: "public", table: "group_inbox_invalidations", filter: "viewer_id=eq.viewer" });
  act(() => invalidate());
  expect(screen.queryByText("Peer fixture")).toBeNull();
  await act(async () => invalidate());
  expect(await screen.findByText("Unaffected member")).toBeTruthy();
  await act(async () => stale.resolve(contents("Peer fixture")));
  expect(screen.queryByText("Peer fixture")).toBeNull();

  act(() => setStatus("CHANNEL_ERROR"));
  expect(screen.queryByText("Unaffected member")).toBeNull();
  expect(group).toHaveBeenCalledTimes(3);
});

it("clears choice labels and discards a superseded verification response", async () => {
  const stale = Promise.withResolvers<Response>();
  const choice = (name: string) => Response.json({ choices: [{
    case_id: name, group_id: "synthetic-cohort", actor_kind: "scholar",
    discovery: true, contact: true, group_name: name, can_contact: true,
    authorized_until: new Date(Date.now() + 60_000).toISOString(),
  }] });
  const consent = vi.fn().mockResolvedValueOnce(choice("Original verification"))
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(choice("Replacement verification"));
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (input === "/api/groups/consent") return consent();
    return Response.json({ conversations: [] });
  }));
  render(<VerifiedViewerContext.Provider value="viewer"><InboxV2 /></VerifiedViewerContext.Provider>);
  await act(async () => subscription.subscribe.mock.calls[0][0]("SUBSCRIBED"));
  expect(consent).not.toHaveBeenCalled();
  await act(async () => streamStatus("ok"));
  await screen.findByRole("link", { name: "Open Original verification" });

  const [, , invalidate] = subscription.on.mock.calls[1];
  act(() => invalidate());
  expect(screen.queryByRole("link", { name: "Open Original verification" })).toBeNull();
  await act(async () => invalidate());
  expect(await screen.findByRole("link", { name: "Open Replacement verification" })).toBeTruthy();
  await act(async () => stale.resolve(choice("Original verification")));
  expect(screen.queryByRole("link", { name: "Open Original verification" })).toBeNull();
  act(() => subscription.subscribe.mock.calls[0][0]("CHANNEL_ERROR"));
  expect(screen.queryByRole("link", { name: "Open Replacement verification" })).toBeNull();
});

function streamStatus(status: string, extension = "postgres_changes") {
  const listener = subscription.on.mock.calls.find(([name]) => name === "system");
  if (!listener) throw Error("Group change feed is not monitored");
  listener[2]({ extension, status });
}

it("keeps messages and consent closed until the socket and change feed both acknowledge", async () => {
  const reads: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (input.startsWith("/api/groups/")) reads.push(input);
    if (input === "/api/groups/messages") return contents("Private post");
    return Response.json({ conversations: [], choices: [] });
  }));
  render(<VerifiedViewerContext.Provider value="viewer"><InboxV2 /></VerifiedViewerContext.Provider>);
  const socket = subscription.subscribe.mock.calls[0][0];
  await act(async () => socket("SUBSCRIBED"));
  expect(reads).toEqual([]);
  await act(async () => streamStatus("ok", "presence"));
  expect(reads).toEqual([]);
  await act(async () => streamStatus("ok"));
  await screen.findByText("Private post");
  expect(reads).toContain("/api/groups/consent");
  await act(async () => streamStatus("error"));
  expect(screen.queryByText("Private post")).toBeNull();
  const count = reads.length;
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(reads).toHaveLength(count);
  await act(async () => streamStatus("ok"));
  await screen.findByText("Private post");
  await act(async () => socket("TIMED_OUT"));
  expect(screen.queryByText("Private post")).toBeNull();
  await act(async () => socket("SUBSCRIBED"));
  expect(screen.queryByText("Private post")).toBeNull();
  await act(async () => streamStatus("ok"));
  await screen.findByText("Private post");
});

it("ignores late change acknowledgements belonging to a previous viewer", async () => {
  const group = vi.fn().mockResolvedValueOnce(contents("Previous content"))
    .mockResolvedValueOnce(contents("Current content"));
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (input === "/api/groups/messages") return group();
    return Response.json({ conversations: [], choices: [] });
  }));
  const inbox = (id: string) => <VerifiedViewerContext.Provider value={id}><InboxV2 /></VerifiedViewerContext.Provider>;
  const view = render(inbox("one"));
  const ready = { extension: "postgres_changes", status: "ok" };
  const oldStream = subscription.on.mock.calls[2][2];
  await act(async () => {
    subscription.subscribe.mock.calls[0][0]("SUBSCRIBED");
    oldStream(ready);
  });
  await screen.findByText("Previous content");
  view.rerender(inbox("two"));
  await act(async () => {
    subscription.subscribe.mock.calls[1][0]("SUBSCRIBED");
    oldStream(ready);
  });
  expect(screen.queryByText("Previous content")).toBeNull();
  expect(group).toHaveBeenCalledTimes(1);
  await act(async () => subscription.on.mock.calls[5][2](ready));
  await screen.findByText("Current content");
  await act(async () => oldStream({ ...ready, status: "error" }));
  expect(screen.getByText("Current content")).toBeTruthy();
});
