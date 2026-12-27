import { Activity } from "react";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/invitations/manage/route";
import InvitationsPage from "@/app/invitations/page";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { LEARNER_ROLES } from "@/lib/auth/learner-authority";
const signedIn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({requireUser:signedIn}));
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import InvitationCenter from "@/components/invitations/InvitationCenter";

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers();});
const pending={id:"11111111-1111-4111-8111-111111111111", invitee_name:"Sample", invitee_email:"sample@example.invalid",
  relationship:"parent_guardian", status:"pending",invite_code:"ABCDEF123456"};
const created={ok:true, invitation:{id:pending.id,inviteeName:"Sample",inviteeEmail:pending.invitee_email,inviteCode:pending.invite_code,
  relationship:pending.relationship,status:"pending"},deliveryStatus:"failed",email:{url:window.location.origin+"/invite/"+"a".repeat(64)}};
const list=(status="pending")=>Response.json({authorized:true,invitations:[{...pending,status}]});
function surface(mode: "visible" | "hidden") {
  return <Activity mode={mode}><InvitationCenter /></Activity>;
}
async function setup(){
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json({authorized:true,invitations:[]}));
  vi.stubGlobal("fetch",fetcher);
  vi.stubGlobal("confirm",()=>true);
  const view = render(surface("visible"));
  fireEvent.change(await screen.findByLabelText("Invitee name"),{target:{value:"Sample"}});
  fireEvent.change(screen.getByLabelText("Invitee email"),{target:{value:pending.invitee_email}});
  return Object.assign(fetcher,{resume:async()=>{
    await act(async()=>view.rerender(surface("hidden")));
    await act(async()=>view.rerender(surface("visible")));
  }});
}
function send(){fireEvent.click(screen.getByRole("button",{name:/Send Support/}));}
function privateDetailsHidden(){
  expect(screen.queryByText("Open invitation link")).toBeNull();
  expect(screen.queryAllByText(pending.invite_code)).toHaveLength(0);
}
async function ready(){
  const fetcher=await setup();
  fetcher.mockResolvedValueOnce(Response.json(created,{status:202})).mockResolvedValueOnce(list());
  send();
  await screen.findByText("Open invitation link");
  return fetcher;
}
it("removes private details immediately on withdrawal and validates the refreshed list",async()=>{
  const fetcher=await ready();
  let finish!:(r:Response)=>void;
  fetcher.mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;})).mockResolvedValueOnce(list("withdrawn"));
  const withdraw=screen.getByText("Withdraw pending request");
  fireEvent.click(withdraw);
  privateDetailsHidden();
  expect(screen.getByRole("button",{name:/Send Support/}).hasAttribute("disabled")).toBe(true);
  fireEvent.click(withdraw);
  expect(fetcher).toHaveBeenCalledTimes(4);
  finish(Response.json({ok:true}));
  await screen.findByText(/withdrawn/i);
  privateDetailsHidden();
  expect(screen.queryByText("Withdraw pending request")).toBeNull();
});
it.each(["missing receipt","failed refresh","still pending"])("requires a read-only check after %s",async reason=>{
  const fetcher=await ready();
  fetcher.mockResolvedValueOnce(Response.json(reason==="missing receipt"?{}:{ok:true}));
  if(reason==="failed refresh") fetcher.mockRejectedValueOnce(new Error("fixture"));
  if(reason==="still pending") fetcher.mockResolvedValueOnce(list());
  fireEvent.click(screen.getByText("Withdraw pending request"));
  const retry=await screen.findByText("Check invitations");
  privateDetailsHidden();
  expect(screen.getByRole("button",{name:/Send Support/}).hasAttribute("disabled")).toBe(true);
  fetcher.mockResolvedValueOnce(list("withdrawn"));
  fireEvent.click(retry);
  await screen.findByText(/withdrawn/i);
  expect(fetcher.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(2);
  privateDetailsHidden();
});
it("discards a creation receipt already superseded by a decision",async()=>{
  const fetcher=await setup();
  fetcher.mockResolvedValueOnce(Response.json(created)).mockResolvedValueOnce(list("accepted"));
  send();
  await screen.findByText(/accepted/);
  privateDetailsHidden();
});
it("does not offer a mismatched link or a duplicate send on malformed success",async()=>{
  const fetcher=await setup();
  fetcher.mockResolvedValueOnce(Response.json({...created,invitation:{...created.invitation,inviteeEmail:"different@example.invalid"}}));
  send();
  await screen.findByText("Check invitations");
  privateDetailsHidden();
  send();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("bounds a stalled withdrawal and ignores its late reply",async()=>{
  const fetcher=await ready();
  vi.useFakeTimers();
  let finish!:(r:Response)=>void;
  fetcher.mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;}));
  fireEvent.click(screen.getByText("Withdraw pending request"));
  await act(()=>vi.advanceTimersByTimeAsync(120001));
  expect(screen.getByText("Check invitations")).toBeTruthy();
  await act(async()=>finish(Response.json({ok:true})));
  privateDetailsHidden();
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it("keeps a confirmed withdrawal hidden even when a manual read returns stale data",async()=>{
  const fetcher=await ready();
  fetcher.mockResolvedValueOnce(Response.json({ok:true})).mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByText("Withdraw pending request"));
  const check=await screen.findByText("Check invitations");
  fetcher.mockResolvedValueOnce(list());
  fireEvent.click(check);
  await screen.findByText("Check invitations");
  privateDetailsHidden();
  expect(screen.queryByText("Withdraw pending request")).toBeNull();
});
it("removes the form and codes on loss of permission",async()=>{
  const fetcher=await ready();
  fetcher.mockResolvedValueOnce(Response.json({ok:true})).mockResolvedValueOnce(Response.json({},{status:403}));
  fireEvent.click(screen.getByText("Withdraw pending request"));
  await screen.findByText(/account cannot currently send/);
  privateDetailsHidden();
  expect(screen.queryByLabelText("Invitee email")).toBeNull();
});
it("rejects a link to a different origin",async()=>{
  const fetcher=await setup();
  fetcher.mockResolvedValueOnce(Response.json({...created,email:{url:"https://example.invalid/invite/"+"a".repeat(64)}}));
  send();
  await screen.findByText("Check invitations");
  privateDetailsHidden();
});
it("keeps a cancelled withdrawal intact without issuing a request",async()=>{
  const fetcher=await ready();
  vi.stubGlobal("confirm",()=>false);
  fireEvent.click(screen.getByText("Withdraw pending request"));
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(screen.getByText("Open invitation link")).toBeTruthy();
});

it("keeps the complete proposed role visible beside a narrow select",async()=>{
  await setup();
  const role=screen.getByLabelText("Proposed supporter account type");
  fireEvent.change(role,{target:{value:"district_admin"}});
  expect(screen.getByText("Selected role: District / School Administrator").id).toBe(role.getAttribute("aria-describedby"));
  expect(role.style.minWidth).toBe("0px");
  expect(role.closest("form")?.style.gridTemplateColumns).toBe("minmax(0, 1fr)");
});
it("specifies a minimum touch height and allows names to wrap",async()=>{
  const fetcher=await setup();
  const name="Sample"+"Supporter".repeat(8);
  fireEvent.change(screen.getByLabelText("Invitee name"),{target:{value:name}});
  fetcher.mockResolvedValueOnce(Response.json({...created,invitation:{...created.invitation,inviteeName:name}}))
    .mockResolvedValueOnce(Response.json({authorized:true,invitations:[{...pending,invitee_name:name}]}));
  send();
  await screen.findByText("Open invitation link");
  for(const control of document.querySelectorAll<HTMLElement>("button, input, select, a")){
    expect(control.style.minHeight).toBe("44px");
  }
  expect(screen.getByText(name).closest("main")?.style.overflowWrap).toBe("anywhere");
});

async function openCenter(role:string, active=true, mode:string|null=null) {
  const profile = {select:()=>profile,eq:()=>profile,
    maybeSingle:async()=>({data:{role,profile_mode:mode,is_active:active}})};
  const history = {select:()=>history,eq:()=>history,order:()=>history,limit:async()=>({data:[]})};
  const from=vi.fn((table:string)=>table==="profiles"?profile:history);
  signedIn.mockResolvedValue({user:{id:"fixture",email:"test@example.invalid"},supabase:{from}});
  const fetcher=vi.fn((path:string)=>GET(new NextRequest("http://localhost"+path)));
  vi.stubGlobal("fetch",fetcher);
  await act(async()=>{render(await InvitationsPage({searchParams:Promise.resolve({})}));});
  return {from,fetcher};
}

it.each(PUBLIC_ONBOARDING_ROLES)("opens the received invitation handoff for %s without granting sender access",async role=>{
  const {from,fetcher}=await openCenter(role);
  const sender=LEARNER_ROLES.some(r=>r===role);
  const inbox=screen.getByRole("link",{name:"Review invitations I received"});
  expect(inbox.getAttribute("href")).toBe("/invitations/received");
  expect(inbox.style.minHeight).toBe("44px");
  expect(Boolean(screen.queryByLabelText("Invitee email"))).toBe(sender);
  expect(Boolean(screen.queryByText("View pending invitations"))).toBe(sender);
  expect(from.mock.calls.some(([table])=>table==="support_invitations")).toBe(sender);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("/api/invitations/manage");
});
it.each([["admin",true,"mentor"],["founder",true,"scholar"],["coach",false,null],["invalid",true,null]] as const)(
  "keeps both paths closed for %s with active=%s",async(role,active,mode)=>{
    const {from}=await openCenter(role,active,mode);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByLabelText("Invitee email")).toBeNull();
    expect(from).not.toHaveBeenCalledWith("support_invitations");
  });

it.each(["permission loss","withdrawal","failed read","pending read"])("closes private sender state on Activity resume after %s",async reason=>{
  const fetcher=await ready();
  const held=Promise.withResolvers<Response>();
  fetcher.mockReturnValueOnce(held.promise);
  await fetcher.resume();
  if(reason==="permission loss") await act(async()=>held.resolve(Response.json({},{status:403})));
  if(reason==="withdrawal") await act(async()=>held.resolve(list("withdrawn")));
  if(reason==="failed read") await act(async()=>held.reject(new Error("offline")));
  privateDetailsHidden();
  expect(screen.queryByText("Withdraw pending request")).toBeNull();
  if(reason!=="withdrawal") expect(screen.queryByLabelText("Invitee email")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(fetcher.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(1);
});

it("rechecks an interrupted send without replaying the POST or showing a late link",async()=>{
  const fetcher=await setup();
  const held=Promise.withResolvers<Response>();
  fetcher.mockReturnValueOnce(held.promise).mockResolvedValueOnce(list("withdrawn"));
  send();
  await fetcher.resume();
  await act(async()=>held.resolve(Response.json(created,{status:202})));
  await screen.findByText(/withdrawn/i);
  privateDetailsHidden();
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(1);
});
