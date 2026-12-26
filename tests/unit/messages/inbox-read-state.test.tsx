import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

const receipt={currentUserId:"viewer",conversationId:"room",receipts:{own:2,peer:7}};
const time="2026-12-26T14:00:00Z";
async function setup(result:unknown=receipt){
  const reads=vi.fn().mockImplementation(async()=>Response.json(result));
  const marks=vi.fn();
  const messages=["own","peer"].map(id=>({id,sender_id:id==="own"?"viewer":"peer",body:id,created_at:time,delivery_state:"DELIVERED"}));
  const rooms=["room","second"].map(id=>({id,unreadCount:1,messages,relationship:{relationship:id}}));
  vi.stubGlobal("fetch",vi.fn(async (path:string,init:RequestInit={})=>{
    if(path.startsWith("/api/messages/read-receipts")) return init.method==="POST"?marks(init):reads(init);
    return Response.json({conversations:path==="/api/support-network/messages"?rooms:[]});
  }));
  render(<VerifiedViewerContext.Provider value="viewer"><InboxV2/></VerifiedViewerContext.Provider>);
  await waitFor(()=>expect(reads).toHaveBeenCalledOnce());
  return {reads,marks,mark:()=>fireEvent.click(screen.getByRole("button",{name:"Mark read"})),
    switchRoom:()=>fireEvent.click(screen.getByRole("button",{name:/second/}))};
}
it("displays counts only on the viewer's messages and never writes on open",async()=>{
  const {marks,reads}=await setup();
  await screen.findByText(/Seen by 2/);
  expect(screen.queryByText(/Seen by 7/)).toBeNull();
  expect(marks).not.toHaveBeenCalled();
  expect(new Headers(reads.mock.calls[0][0].headers).get("X-Playbook-Viewer")).toBe("viewer");
});
it.each([{currentUserId:"peer"},{conversationId:"wrong"},{receipts:{own:3.5}}])("drops invalid or stale count responses %#",async delta=>{
  await setup({...receipt,...delta});
  expect(screen.queryByText(/Seen by/)).toBeNull();
});
it("hides the previous count immediately when selecting another thread",async()=>{
  const {reads,switchRoom}=await setup();
  await screen.findByText(/Seen by 2/);
  reads.mockReturnValueOnce(new Promise(()=>{}));
  switchRoom();
  expect(screen.queryByText(/Seen by/)).toBeNull();
});
it("does not overlap marks and ignores an old response after switching",async()=>{
  const {reads,marks,mark,switchRoom}=await setup();
  const pending=Promise.withResolvers<Response>();
  marks.mockReturnValue(pending.promise);
  mark();
  mark();
  expect(marks).toHaveBeenCalledOnce();
  expect(new Headers(marks.mock.calls[0][0].headers).get("X-Playbook-Viewer")).toBe("viewer");
  reads.mockResolvedValueOnce(Response.json({...receipt,conversationId:"second",receipts:{own:1}}));
  switchRoom();
  await screen.findByText(/Seen ·/);
  await act(async()=>pending.resolve(Response.json({...receipt,readAt:time})));
  expect(screen.queryByText(/Seen by 2/)).toBeNull();
  expect(reads).toHaveBeenCalledTimes(2);
});
it("never reports an unconfirmed mark or retains stale counts",async()=>{
  const {marks,mark}=await setup();
  marks.mockResolvedValueOnce(Response.json(receipt));
  await act(async()=>{mark();});
  expect(screen.queryByText(/Seen by 2/)).toBeNull();
  expect(screen.getByRole("alert").textContent).toMatch(/confirm/i);
});
it("confirms an explicit mark without a redundant receipt request",async()=>{
  const {reads,marks,mark}=await setup();
  marks.mockResolvedValueOnce(Response.json({...receipt,readAt:time,receipts:{own:1}}));
  mark();
  await screen.findByText(/Seen ·/);
  expect(reads).toHaveBeenCalledOnce();
  expect(marks).toHaveBeenCalledOnce();
});
