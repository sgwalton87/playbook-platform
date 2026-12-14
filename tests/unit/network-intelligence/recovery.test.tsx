import React from "react";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import Network from "@/components/network-intelligence/NetworkIntelligenceDashboard";

afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks()});
const counts=()=>Response.json({version:1,active:1,pending:0,helpers:1});

it("clears private choices offline and rechecks access before restoring suggestions",async()=>{
  const send=vi.fn().mockResolvedValueOnce(counts()).mockResolvedValueOnce(new Response(null,{status:403}));
  vi.stubGlobal("fetch",send);
  render(<Network/>);
  fireEvent.click(await screen.findByText("Accept"));
  fireEvent(window,new Event("offline"));
  expect(screen.getByRole("alert").textContent).toContain("offline");
  expect(screen.queryByText("Accept")).toBeNull();
  fireEvent(window,new Event("online"));
  expect((await screen.findByRole("alert")).textContent).toContain("learner account");
  expect(send).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Accept")).toBeNull();
});

it("allows a retry after a stalled read and ignores the late response",async()=>{
  vi.useFakeTimers();
  let finish!:(r:Response)=>void;
  const send=vi.fn().mockReturnValueOnce(new Promise(resolve=>{finish=resolve}))
    .mockResolvedValueOnce(new Response(null,{status:403}));
  vi.stubGlobal("fetch",send);
  render(<Network/>);
  act(()=>vi.advanceTimersByTime(15000));
  expect(screen.getByRole("alert").textContent).toContain("too long");
  expect(send.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async()=>{fireEvent.click(screen.getByText("Refresh network"))});
  await act(async()=>finish(counts()));
  expect(screen.getByRole("alert").textContent).toContain("learner account");
  expect(screen.queryByText("Accept")).toBeNull();
});

it("aborts hidden reads and coalesces simultaneous resume events",async()=>{
  const send=vi.fn().mockReturnValueOnce(new Promise(()=>{})).mockResolvedValueOnce(counts());
  vi.stubGlobal("fetch",send);
  render(<Network/>);
  const hidden=vi.spyOn(document,"hidden","get").mockReturnValue(true);
  fireEvent(document,new Event("visibilitychange"));
  expect(send.mock.calls[0][1].signal.aborted).toBe(true);
  hidden.mockReturnValue(false);
  fireEvent(document,new Event("visibilitychange"));
  fireEvent(window,new Event("focus"));
  await screen.findByText("Plan a support request");
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls.every(([,options])=>!options.method)).toBe(true);
});
