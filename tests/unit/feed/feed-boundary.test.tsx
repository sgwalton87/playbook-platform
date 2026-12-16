import { act, fireEvent, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useFeedBoundary } from "@/lib/feed/useFeedBoundary";

const { auth, unsubscribe } = vi.hoisted(() => ({auth: vi.fn(),unsubscribe: vi.fn()}));
vi.mock("@/lib/supabaseClient", () => ({supabase: {auth:{onAuthStateChange:auth}}}));

it("clears before restoring or refocusing, resets drafts for a new identity and detaches on unmount", () => {
  auth.mockReturnValue({data:{subscription:{unsubscribe}}});
  const events: string[] = [];
  const {unmount} = renderHook(() => useFeedBoundary(
    () => events.push("clear"), () => events.push("reload"), () => events.push("reset"),
  ));
  fireEvent(window,new PageTransitionEvent("pagehide",{persisted:true}));
  fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}));
  fireEvent.focus(window);
  expect(events).toEqual(["clear","clear","reload","clear","reload"]);
  const notify=auth.mock.calls[0][0];
  act(()=>{
    notify("INITIAL_SESSION",{user:{id:"a"}});
    notify("TOKEN_REFRESHED",{user:{id:"a"}});
    notify("SIGNED_IN",{user:{id:"b"}});
  });
  expect(events.filter(e=>e==="reset")).toHaveLength(1);
  unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
  fireEvent.focus(window);
  expect(events).toHaveLength(6);
});
