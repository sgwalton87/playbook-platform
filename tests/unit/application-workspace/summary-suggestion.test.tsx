import React from "react";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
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
