import React from "react";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import SummaryReview from "@/components/playbook-record/SummaryReview";
import {decide,suggestSummary} from "@/lib/playbook-record/suggestions";
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("keeps accepted and dismissed decisions terminal and drops untrusted fields",()=>{
  const item={title:"Service",sourceId:"abc",verified:true,notes:"secret"};
  const suggestion=suggestSummary(item);
  expect(JSON.stringify(suggestion)).not.toMatch(/secret|verified/);
  for(const action of ["accept","dismiss"] as const){
    const result=decide(suggestion,action);
    expect(decide(result,{edit:"changed"})).toBe(result);
  }
});
it("requires explicit confirmation after generating, editing, deferring and accepting",async()=>{
  const send=vi.fn().mockResolvedValueOnce(Response.json({record:{summary:"Original",revision:"date",id:"record"}}))
    .mockImplementation(async()=>Response.json({version:1,next:null,items:[{sourceId:"abc",title:"Art"}]}));
  vi.stubGlobal("fetch",send);
  render(<SummaryReview owner="owner"/>);
  const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
  const pick=async()=>{
    click("Suggest wording from an achievement");
    fireEvent.change(await screen.findByLabelText("Pick a saved achievement"),{target:{value:"abc"}});
  };
  await screen.findByDisplayValue("Original");
  await pick();click("Dismiss suggestion");
  expect(screen.getByDisplayValue("Original")).toBeTruthy();
  await pick();
  fireEvent.change(screen.getByLabelText("Edit suggestion"),{target:{value:"My art"}});
  click("Decide later");click("Resume suggestion");click("Use in draft");
  expect(screen.getByDisplayValue("My art")).toBeTruthy();
  click("Review change");
  expect(send.mock.calls.every(call=>!call[1].method)).toBe(true);
  expect(screen.getByText("Original")).toBeTruthy();
  click("Confirm and save");
  expect(JSON.parse(send.mock.calls[3][1].body)).toEqual({id:"record",revision:"date",summary:"My art",consent:true,requestId:expect.any(String)});
});

it("restores unsaved wording without overwriting later edits or crossing owners",async()=>{
  const read=vi.fn(async (url:string)=>Response.json(url.endsWith("/summary")
    ? {record:{summary:"Original",revision:"v1",id:"one"}}
    : {version:1,next:null,items:[{sourceId:"a",title:"Art"}]}));
  vi.stubGlobal("fetch",read);
  const {rerender}=render(<SummaryReview owner="first"/>);
  const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
  const propose=async()=>{
    click("Suggest wording from an achievement");
    fireEvent.change(await screen.findByLabelText("Pick a saved achievement"),{target:{value:"a"}});
    click("Use in draft");
  };
  const field=await screen.findByLabelText("Draft a correction");
  fireEvent.change(field,{target:{value:"My original draft"}});
  await propose();
  click("Undo suggested wording");
  expect(field).toHaveProperty("value","My original draft");
  await propose();
  fireEvent.change(field,{target:{value:"More recent edit"}});
  expect(screen.queryByText("Undo suggested wording")).toBeNull();
  await propose();
  rerender(<SummaryReview owner="second"/>);
  await screen.findByDisplayValue("Original");
  expect(screen.queryByText("Undo suggested wording")).toBeNull();
  expect(screen.queryByDisplayValue("More recent edit")).toBeNull();
  expect(read.mock.calls.every(([url])=>url.startsWith("/api/record/"))).toBe(true);
});

it("requires a fresh achievement read after reconnect, while keeping separately typed draft text",async()=>{
  const send=vi.fn()
    .mockResolvedValueOnce(Response.json({record:{summary:"Original",revision:"v1",id:"record"}}))
    .mockResolvedValueOnce(Response.json({version:1,next:null,items:[{sourceId:"abc",title:"Private Art"}]}))
    .mockResolvedValueOnce(new Response(null,{status:403}));
  vi.stubGlobal("fetch",send);
  render(<SummaryReview owner="owner"/>);
  const correction=await screen.findByLabelText("Draft a correction");
  fireEvent.change(correction,{target:{value:"My separate draft"}});
  fireEvent.click(screen.getByRole("button",{name:"Suggest wording from an achievement"}));
  fireEvent.change(await screen.findByLabelText("Pick a saved achievement"),{target:{value:"abc"}});
  fireEvent.click(screen.getByRole("button",{name:"Decide later"}));
  expect(screen.getByRole("button",{name:"Resume suggestion"})).toBeTruthy();
  fireEvent(window,new Event("offline"));
  fireEvent(window,new Event("online"));
  expect(screen.queryByRole("button",{name:"Resume suggestion"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Use in draft"})).toBeNull();
  expect(correction).toHaveProperty("value","My separate draft");
  fireEvent.click(screen.getByRole("button",{name:"Suggest wording from an achievement"}));
  await screen.findByText("Could not load achievements. Check your sign-in and try again.");
  expect(screen.queryByText("Private Art")).toBeNull();
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls.every(call=>!call[1].method)).toBe(true);
});

it("ignores an in-flight list response after a cached page is restored",async()=>{
  let finish:(response:Response)=>void=()=>{};
  const send=vi.fn()
    .mockResolvedValueOnce(Response.json({record:{summary:"Original",revision:"v1",id:"record"}}))
    .mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;}));
  vi.stubGlobal("fetch",send);
  render(<SummaryReview owner="owner"/>);
  await screen.findByDisplayValue("Original");
  fireEvent.click(screen.getByRole("button",{name:"Suggest wording from an achievement"}));
  const signal=send.mock.calls[1][1].signal as AbortSignal;
  const pageShow=new Event("pageshow");
  Object.defineProperty(pageShow,"persisted",{value:true});
  fireEvent(window,pageShow);
  expect(signal.aborted).toBe(true);
  await act(async()=>finish(Response.json({version:1,next:null,items:[{sourceId:"abc",title:"Stale title"}]})));
  expect(screen.queryByText("Stale title")).toBeNull();
  expect(screen.queryByLabelText("Pick a saved achievement")).toBeNull();
  expect(screen.getByRole("button",{name:"Suggest wording from an achievement"})).toBeTruthy();
});
