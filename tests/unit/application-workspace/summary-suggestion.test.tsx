import React from "react";
import {fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import SummaryReview from "@/components/playbook-record/SummaryReview";
import {decide,suggestSummary} from "@/lib/playbook-record/suggestions";
afterEach(()=>vi.unstubAllGlobals());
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
