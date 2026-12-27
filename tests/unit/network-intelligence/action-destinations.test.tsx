import React from "react";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import Network from "@/components/network-intelligence/NetworkIntelligenceDashboard";
import Pending from "@/components/invitations/PendingInvitations";
import Support from "@/components/application-workspace/ApplicationSupportRequestPanel";

afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals()});
const invitation={id:"abc",invitee_name:"Sam",invitee_email:"sam+mentor@example.org",relationship:"mentor",created_at:"2026-12-01T00:00:00Z"};
const list=()=>Response.json({invitations:[invitation],more:false});
const click=(label:string)=>fireEvent.click(screen.getByRole("button",{name:label}));

it("opens real destinations instead of fake acceptance",async()=>{
  const fetch=vi.fn().mockResolvedValue(Response.json({version:1,pending:1,helpers:1,active:1,requestsAvailable:true}));
  vi.stubGlobal("fetch",fetch);
  render(<Network/>);
  expect((await screen.findByText("View pending invitations")).getAttribute("href")).toBe("/invitations?view=pending");
  expect(screen.getByText("Start a support request").getAttribute("href")).toBe("/application-workspaces?view=request");
  expect(screen.getByText("1 connection with task permission")).toBeTruthy();
  expect(screen.queryByText("Accept")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("drafts without sending, previews withdrawal and refreshes after confirmation",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(list()).mockResolvedValueOnce(Response.json({ok:true}))
    .mockResolvedValueOnce(Response.json({invitations:[],more:false}));
  vi.stubGlobal("fetch",fetch);
  render(<Pending/>);
  await screen.findByText("Sam");
  expect(fetch.mock.calls[0][0]).toBe("/api/invitations/manage?view=pending&offset=0");
  click("Draft reminder");
  const draft=decodeURIComponent(screen.getByText("Open email draft").getAttribute("href")!);
  expect(draft).toContain("mailto:sam+mentor@example.org?");
  expect(draft).toContain("/invitations/received");
  expect(draft).not.toContain("abc");
  click("Withdraw invitation");click("Keep invitation");
  expect(fetch).toHaveBeenCalledTimes(1);
  click("Withdraw invitation");click("Confirm withdrawal");
  await screen.findByText("You have no pending invitations.");
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({action:"withdraw",invitationId:"abc"});
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("does not report success if an invitation was already handled",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(list()).mockResolvedValueOnce(new Response(null,{status:409}))
    .mockResolvedValueOnce(new Response(null,{status:403})));
  render(<Pending/>);await screen.findByText("Sam");
  click("Withdraw invitation");click("Confirm withdrawal");
  await screen.findByText(/no longer pending/);
  await screen.findByRole("alert");
  expect(screen.queryByText("Sam")).toBeNull();
});

const context={workspaces:[{id:"one",opportunity_name:"Summer internship"}],
  relationships:[{id:"two",supporter_name:"Kim",supporter_email:"kim@example.org",relationship:"mentor"}],categories:["OTHER"]};
async function fill(){
  render(<Support/>);
  await enterRequest();
}
async function enterRequest(){
  await screen.findByText("Choose an application");
  for(const [field,value] of [["Application workspace","one"],["Authorized supporter","two"],["Support category","OTHER"],["What support do you need?","Review my essay"]]){
    const input=screen.getByLabelText(field,{exact:false}) as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.change(input,{target:{value}});
  }
  click("Review request");
}
it("requires review and keeps the request identity after an interrupted send",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(Response.json(context)).mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(Response.json({ok:true,request:{requestId:"receipt-1"}}));
  vi.stubGlobal("fetch",fetch);
  await fill();
  expect(screen.getByText(/kim@example.org/)).toBeTruthy();
  click("Edit request");click("Review request");
  expect(fetch).toHaveBeenCalledTimes(1);
  click("Send request");await screen.findByRole("alert");click("Retry request");
  await screen.findByText(/receipt-1/);
  expect(fetch.mock.calls[1][1].body).toBe(fetch.mock.calls[2][1].body);
  expect(screen.queryByText("Send request")).toBeNull();
});
it("starts a fresh request in place and refreshes permissions without resending",async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(Response.json(context))
    .mockResolvedValueOnce(Response.json({ok:true,request:{requestId:"first-receipt"}}))
    .mockResolvedValueOnce(Response.json(context))
    .mockResolvedValueOnce(Response.json({ok:true,request:{requestId:"second-receipt"}}));
  vi.stubGlobal("fetch",fetch);
  await fill();click("Send request");
  await screen.findByText(/first-receipt/);
  click("Start another request");
  expect(screen.queryByText(/first-receipt/)).toBeNull();
  await enterRequest();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[2][1].body).toBeUndefined();
  click("Send request");
  await screen.findByText(/second-receipt/);
  expect(JSON.parse(fetch.mock.calls[3][1].body).requestId).not.toBe(JSON.parse(fetch.mock.calls[1][1].body).requestId);
});
it("clears private review on permission loss",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(Response.json(context)).mockResolvedValueOnce(new Response(null,{status:403})));
  await fill();click("Send request");await screen.findByRole("alert");
  expect(screen.queryByText(/kim@example.org/)).toBeNull();
  expect(screen.queryByText("Review my essay")).toBeNull();
});
it("offers a useful next step without workspaces",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({...context,workspaces:[]})));
  render(<Support/>);
  expect((await screen.findByText("Create an application workspace")).getAttribute("href")).toBe("/application-workspaces#new-application");
});

vi.mock("@/lib/supabaseClient",()=>({supabase:{auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}}}));

const advance = () => act(async()=>{await vi.advanceTimersByTimeAsync(120001);});

it.each(["response","body"])("recovers a stalled pending list %s without showing late recipients",async stage=>{
  vi.useFakeTimers();
  let release!:()=>void;
  const delay=new Promise<void>(resolve=>{release=resolve;});
  const fetch=vi.fn().mockImplementationOnce(async()=>{
    if(stage==="response") await delay;
    return {ok:true,status:200,json:async()=>{await delay;return {invitations:[invitation],more:false};}};
  }).mockResolvedValueOnce(Response.json({invitations:[],more:false}));
  vi.stubGlobal("fetch",fetch);
  await act(async()=>{render(<Pending/>);});
  await advance();
  expect(screen.getByRole("alert").textContent).toMatch(/try again/i);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async()=>{click("Refresh invitations");});
  await act(async()=>{release();});
  expect(screen.getByText("You have no pending invitations.")).toBeTruthy();
  expect(screen.queryByText("Sam")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(["response","body"])("reconciles a stalled withdrawal %s with a single read and no automatic replay",async stage=>{
  vi.useFakeTimers();
  let release!:()=>void;
  const delay=new Promise<void>(resolve=>{release=resolve;});
  const fetch=vi.fn().mockResolvedValueOnce(list()).mockImplementationOnce(async()=>{
    if(stage==="response") await delay;
    return {ok:true,status:200,json:async()=>{await delay;return {ok:true};}};
  }).mockResolvedValueOnce(list());
  vi.stubGlobal("fetch",fetch);
  await act(async()=>{render(<Pending/>);});
  click("Withdraw invitation");
  await act(async()=>{click("Confirm withdrawal");});
  await advance();
  expect(screen.getByText(/Withdrawal could not be confirmed/)).toBeTruthy();
  expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);
  await act(async()=>{release();});
  expect(fetch.mock.calls.map(([,init])=>init.method??"GET")).toEqual(["GET","POST","GET"]);
  expect(screen.queryByText(/Invitation withdrawn/)).toBeNull();
  expect(screen.queryByText("Confirm withdrawal")).toBeNull();
  expect(screen.getByRole("button",{name:"Withdraw invitation"})).toHaveProperty("disabled",false);
});

it("clears a pending withdrawal on page exit and drops the old receipt on restore",async()=>{
  let release!:(value:Response)=>void;
  const fetch=vi.fn().mockResolvedValueOnce(list()).mockReturnValueOnce(new Promise<Response>(resolve=>{release=resolve;}))
    .mockResolvedValueOnce(new Response(null,{status:403}));
  vi.stubGlobal("fetch",fetch);
  render(<Pending/>);
  await screen.findByText("Sam");
  click("Withdraw invitation");click("Confirm withdrawal");
  act(()=>{window.dispatchEvent(new PageTransitionEvent("pagehide"));});
  expect(screen.queryByText("Sam")).toBeNull();
  await act(async()=>{window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));});
  await act(async()=>{release(Response.json({ok:true}));});
  expect(screen.getByRole("alert").textContent).toContain("learner account");
  expect(screen.queryByText(/Invitation withdrawn/)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it.each([200,409])("hides stale pending data after a withdrawal result of %s, including manual refresh",async status=>{
  const fetch=vi.fn().mockResolvedValueOnce(list()).mockResolvedValueOnce(Response.json({ok:status===200},{status}))
    .mockResolvedValueOnce(list()).mockResolvedValueOnce(list())
    .mockResolvedValueOnce(Response.json({invitations:[],more:false}));
  vi.stubGlobal("fetch",fetch);
  render(<Pending/>);
  await screen.findByText("Sam");
  click("Withdraw invitation");
  await act(async()=>{click("Confirm withdrawal");});
  for(let i=0;i<2;i++){
    expect(screen.queryByText("Sam")).toBeNull();
    expect(screen.queryByText("Draft reminder")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/try again/i);
    await act(async()=>{click("Refresh invitations");});
  }
  expect(screen.getByText("You have no pending invitations.")).toBeTruthy();
  expect(fetch.mock.calls.map(([,init])=>init.method??"GET")).toEqual(["GET","POST","GET","GET","GET"]);
});
