import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CompassLayout from "@/app/compass/layout";

const auth = vi.hoisted(() => ({getUser:vi.fn(), onAuthStateChange:vi.fn()}));
vi.mock("@/lib/supabaseClient", () => ({supabase:{auth}}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

function mount(read: ReturnType<typeof vi.fn>) {
  let change!: (event:string)=>void;
  auth.getUser.mockResolvedValue({data:{user:{id:"owner"}}});
  auth.onAuthStateChange.mockImplementation(fn => {
    change=fn;
    return {data:{subscription:{unsubscribe:vi.fn()}}};
  });
  vi.stubGlobal("fetch",read);
  render(<CompassLayout><p>Academic panel</p></CompassLayout>);
  return (event:string)=>act(()=>change(event));
}

it("refreshes only the current summary and removes withheld text without an error",async()=>{
  const read=vi.fn().mockResolvedValueOnce(Response.json({record:{summary:"First plan",notes:"private"}}))
    .mockResolvedValueOnce(Response.json({record:{summary:"New plan"}}))
    .mockResolvedValueOnce(Response.json({record:null}));
  mount(read);
  await screen.findByText("First plan");
  expect(read).toHaveBeenCalledWith("/api/record/summary",expect.objectContaining({
    cache:"no-store",headers:{"x-record-owner":"owner"}
  }));
  expect(screen.queryByText("private")).toBeNull();
  fireEvent.click(screen.getByText("Refresh Record"));
  await screen.findByText("New plan");
  expect(screen.queryByText("First plan")).toBeNull();
  fireEvent.click(screen.getByText("Refresh Record"));
  await screen.findByText(/No summary is available/);
  expect(screen.queryByText("New plan")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Academic panel")).toBeTruthy();
});

it("ignores an old response after sign-out and checks permission again on return",async()=>{
  let resolve!: (r:Response)=>void;
  const read=vi.fn().mockReturnValueOnce(new Promise<Response>(done=>{resolve=done;}))
    .mockResolvedValueOnce(new Response(null,{status:403}));
  const change=mount(read);
  await waitFor(()=>expect(read).toHaveBeenCalledTimes(1));
  change("SIGNED_OUT");
  await act(async()=>resolve(Response.json({record:{summary:"Old identity"}})));
  expect(screen.queryByText("Old identity")).toBeNull();
  fireEvent(window,new Event("pageshow"));
  await screen.findByText(/Private guidance is hidden/);
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Academic panel")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("hides prior guidance during focus revalidation and after a withdrawn grant",async()=>{
  let resolve!: (r:Response)=>void;
  const read=vi.fn().mockResolvedValueOnce(Response.json({record:{summary:"Fictional guidance"}}))
    .mockReturnValueOnce(new Promise<Response>(done=>{resolve=done;}));
  mount(read);
  await screen.findByText("Fictional guidance");
  fireEvent.focus(window);
  expect(screen.queryByText("Fictional guidance")).toBeNull();
  expect(screen.queryByText("Academic panel")).toBeNull();
  await waitFor(()=>expect(read).toHaveBeenCalledTimes(2));
  await act(async()=>resolve(new Response(null,{status:403})));
  await screen.findByText(/Private guidance is hidden/);
  expect(screen.queryByText("Academic panel")).toBeNull();
  expect(read.mock.calls.every(([url,init])=>url==="/api/record/summary" &&
    init.cache==="no-store" && (init.method ?? "GET")==="GET")).toBe(true);
});
