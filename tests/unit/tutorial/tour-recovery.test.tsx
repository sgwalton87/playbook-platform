import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FirstLoginTour from "@/components/tutorial/FirstLoginTour";
import { getFirstLoginTutorial } from "@/lib/tutorial";

vi.mock("@/components/experience/ExperienceModeBanner", () => ({default: () => null}));
const request = vi.fn();
const snapshot = { owner:"fixture", role:"scholar", reviewed:[] };
const first = getFirstLoginTutorial("scholar")[0].id;
const saved = { ...snapshot, reviewed:[first] };
const tick = async (ms=0) => { await act(async()=>{ await vi.advanceTimersByTimeAsync(ms); }); };
const toggle = () => fireEvent.click(screen.getAllByRole("checkbox")[0]);
beforeEach(()=>{
  vi.useFakeTimers();
  vi.stubGlobal("fetch",request);
});
afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  request.mockReset();
});

it("bounds loading and ignores a late response after a new account loads", async()=>{
  let finish!: (response:Response)=>void;
  request.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}))
    .mockResolvedValueOnce(Response.json({...snapshot, owner:"second",role:"family"}));
  render(<FirstLoginTour/>);
  await tick(120_000);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Reload my tour"}));
  await tick();
  finish(Response.json(saved));
  await tick();
  expect(screen.getByRole("progressbar")).toHaveProperty("value",0);
  expect(screen.getAllByRole("checkbox")[0].getAttribute("aria-label")).toContain(getFirstLoginTutorial("family")[0].title);
  expect(request.mock.calls.map(([,options])=>options.method ?? "GET")).toEqual(["GET","GET"]);
});

it.each([true,false])("rechecks uncertain saves without replay when the server saved = %s",async recorded=>{
  request.mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce({ok:true, json:()=>new Promise(()=>{})})
    .mockResolvedValueOnce(Response.json(recorded ? saved : snapshot));
  render(<FirstLoginTour/>);
  await tick();
  toggle();
  expect(screen.getAllByRole("checkbox")[0]).toHaveProperty("disabled",true);
  await tick(120_000);
  expect(screen.getByRole("alert").textContent).toMatch(/confirm/);
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(request.mock.calls[1][1].signal.aborted).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Reload my tour"}));
  await tick();
  expect(request.mock.calls.map(([,options])=>options.method ?? "GET")).toEqual(["GET","PATCH","GET"]);
  expect(request.mock.calls[2][1].cache).toBe("no-store");
  expect(screen.getAllByRole("checkbox")[0]).toHaveProperty("checked",recorded);
  expect(screen.getByRole("progressbar")).toHaveProperty("value",recorded ? 20 : 0);
});

it.each([
  {owner:123}, {owner:"  "}, {role:["scholar"]}, {reviewed:[first,first]},
  {reviewed:[getFirstLoginTutorial("mentor")[0].id]},
])("disallows invalid tour data %j", async invalid=>{
  request.mockResolvedValueOnce(Response.json({...snapshot,...invalid}));
  render(<FirstLoginTour/>);
  await tick();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
});

it("does not accept malformed markers even if the requested change appears",async()=>{
  request.mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(Response.json({...snapshot,reviewed:[first,"unrecognized"]}));
  render(<FirstLoginTour/>);
  await tick();
  toggle();
  await tick();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
});

it("cancels a pending save when leaving the tour",async()=>{
  request.mockResolvedValueOnce(Response.json(snapshot)).mockReturnValueOnce(new Promise(()=>{}));
  const view=render(<FirstLoginTour/>);
  await tick();
  toggle();
  view.unmount();
  expect(request.mock.calls[1][1].signal?.aborted).toBe(true);
  await tick(120_000);
  expect(request).toHaveBeenCalledTimes(2);
});
