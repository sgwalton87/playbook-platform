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
vi.mock("@/components/messages/SupervisedGroupChoices", () => ({ SupervisedGroupChoices: () => null }));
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
