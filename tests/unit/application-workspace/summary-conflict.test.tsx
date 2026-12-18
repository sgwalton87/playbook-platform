import React from "react";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import SummaryReview from "@/components/playbook-record/SummaryReview";

afterEach(()=>{cleanup();vi.unstubAllGlobals()});
const snapshot=(summary:string,id="record")=>Response.json({record:{id,summary,revision:"revision-"+summary}});
const click=(text:string)=>fireEvent.click(screen.getByRole("button",{name:text}));
async function conflict(next:Response,remove=false){
  const send=vi.fn().mockResolvedValueOnce(snapshot("Original"))
    .mockResolvedValueOnce(new Response(null,{status:409})).mockResolvedValueOnce(next);
  vi.stubGlobal("fetch",send);
  const view=render(<SummaryReview owner="owner"/>);
  await screen.findByDisplayValue("Original");
  if(remove){
    click("Remove summary");click("Confirm removal");
  }else{
    fireEvent.change(screen.getByLabelText("Draft a correction"),{target:{value:"My draft"}});
    click("Review change");click("Confirm and save");
  }
  return {send,view};
}
it("preserves a conflicting edit for comparison and requires fresh consent and revision",async()=>{
  const {send}=await conflict(snapshot("Latest"));
  await screen.findByText("Latest",{selector:"p"});
  expect(screen.getByDisplayValue("My draft")).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(3);
  expect(screen.queryByText("Confirm and save")).toBeNull();
  send.mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(snapshot("My draft"));
  click("Review change");click("Confirm and save");
  await screen.findByText("Summary saved.");
  const first=JSON.parse(send.mock.calls[1][1].body), last=JSON.parse(send.mock.calls[3][1].body);
  expect(last).toMatchObject({revision:"revision-Latest",summary:"My draft",consent:true});
  expect(last.requestId).not.toBe(first.requestId);
});
it("recovers after a failed reload without repeating the write",async()=>{
  const {send}=await conflict(new Response(null,{status:503}));
  await screen.findByText(/Could not confirm/);
  send.mockResolvedValueOnce(snapshot("Latest"));
  click("Reload saved record");
  await screen.findByDisplayValue("My draft");
  expect(send.mock.calls.filter(([,options])=>options.method==="POST")).toHaveLength(1);
  click("Use latest summary");
  expect(screen.getByDisplayValue("Latest")).toBeTruthy();
});
it.each([[true,"record"],[false,"replacement"]] as const)("never carries a deletion or draft to a different record (%s, %s)",async(remove,id)=>{
  const {send}=await conflict(snapshot("Latest",id),remove);
  await screen.findByDisplayValue("Latest");
  expect(screen.queryByText("Confirm removal")).toBeNull();
  expect(send).toHaveBeenCalledTimes(3);
});
it("clears the comparison and draft when the signed-in owner changes",async()=>{
  const {send,view}=await conflict(snapshot("Latest"));
  await screen.findByText("Use latest summary");
  send.mockResolvedValueOnce(snapshot("Other owner","different"));
  view.rerender(<SummaryReview owner="next"/>);
  expect(screen.queryByDisplayValue("My draft")).toBeNull();
  await screen.findByDisplayValue("Other owner");
  expect(screen.queryByText("Use latest summary")).toBeNull();
});
