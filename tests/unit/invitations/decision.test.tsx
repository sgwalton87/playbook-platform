import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/invitations/accept/route";
import Invite from "@/app/invite/[token]/page";
import { INVITE_TOKEN_STORAGE_KEY } from "@/lib/invite-auth";

const token="synthetic_invite_001";
const {push,user,auth}=vi.hoisted(()=>({push:vi.fn(),user:vi.fn(),auth:vi.fn()}));
vi.mock("next/navigation",()=>({useParams:()=>({token}),useRouter:()=>({push})}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth:{getUser:user}}}));
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
beforeEach(()=>{user.mockResolvedValue({data:{user:{id:"fixture"}}});});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();vi.clearAllMocks();localStorage.clear();});
const mentor={relationship:"mentor",status:"accepted",activation_state:"pending_validation",
  validation_request_id:"fixture-validation",destination:"/mentor-os",scholar_id:"fixture-scholar",invitee_name:"Fixture"};
function fixture(role:string,row=mentor,active=true, invitation:{invitee_email:string;invitee_user_id?:string;status:string;destination:string}={invitee_email:"fixture@example.invalid",status:"pending",destination:row.destination}){
  const rpc=vi.fn(async()=>({data:[row]}));
  const from=(name:string)=>{
    const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:name==="profiles"?
      {role,is_active:active}:{relationship:row.relationship,...invitation}})};
    return q;
  };
  auth.mockResolvedValue({user:{id:"fixture",email:"Fixture@example.invalid"},supabase:{from,rpc}});
  vi.stubGlobal("fetch",vi.fn((_url:string,init:RequestInit)=>
    POST(new NextRequest("http://localhost/api/invitations/accept",{method:"POST",body:String(init.body)}))));
  return rpc;
}
async function choose(label="Accept invitation"){
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:label}));});
}
it.each([
  ["family","parent_guardian","active","/family-os"],
  ["mentor","mentor","pending_validation","/mentor-os"],
  ["coach","coach","active_relationship_only","/coach-os"],
  ["high-school-counselor","counselor","active_relationship_only","/counselor-os"],
  ["college-coach","college_recruiter","active_relationship_only","/recruiting-os"],
  ["college-admissions","college_admissions","active_relationship_only","/admissions-os"],
  ["other","community_partner","active_relationship_only","/community-partner-os"],
  ["educator","educator","active_relationship_only","/educator-os"],
  ["district","district_admin","active_relationship_only","/district-os"],
  ["employer","employer_partner","active_relationship_only","/employer-os"],
])("checks %s receipt and preserves another pending invitation",async(role,relationship,activation_state,destination)=>{
  localStorage.setItem(INVITE_TOKEN_STORAGE_KEY,"other");
  const rpc=fixture(role,{...mentor,relationship,activation_state,destination});
  render(<Invite/>);
  await choose();
  expect(rpc).toHaveBeenCalledExactlyOnceWith("claim_support_invitation",{invitation_token:token,desired_status:"accepted"});
  expect(push).toHaveBeenCalledExactlyOnceWith(destination);
  expect(localStorage.getItem(INVITE_TOKEN_STORAGE_KEY)).toBe("other");
  expect(screen.queryByText("Accept invitation")).toBeNull();
});
it.each([{status:"declined"},{destination:"/family-os"},{activation_state:"active"},{validation_request_id:""}])(
  "withholds uncertain result %j",async change=>{
    fixture("mentor",{...mentor,...change});
    render(<Invite/>);
    await choose();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Accept invitation")).toBeNull();
  });
it("denies inactive access before a claim",async()=>{
  const rpc=fixture("mentor",mentor,false);
  render(<Invite/>);
  await choose();
  expect(rpc).not.toHaveBeenCalled();
});
it("does not infer acceptance from a missing decision",async()=>{
  const rpc=fixture("mentor");
  const response=await POST(new NextRequest("http://localhost/",{method:"POST",body:JSON.stringify({token})}));
  expect(response.status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});
it("closes the decision after a confirmed decline even when storage is unavailable",async()=>{
  const rpc=fixture("mentor",{...mentor,status:"declined",activation_state:"declined"});
  vi.spyOn(Storage.prototype,"removeItem").mockImplementation(()=>{throw new Error("unavailable");});
  render(<Invite/>);
  await choose("Decline");
  expect(screen.getByText("Invitation declined.")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
});
it("blocks stale navigation after a timeout and never retries the decision",async()=>{
  vi.useFakeTimers();
  let deliver!:(r:Response)=>void;
  const submit=vi.fn(()=>new Promise<Response>(resolve=>{deliver=resolve;}));
  vi.stubGlobal("fetch",submit);
  render(<Invite/>);
  await choose();
  await act(async()=>{await vi.advanceTimersByTimeAsync(120000);});
  expect(screen.getByRole("link",{name:/invitations/i}).getAttribute("href")).toBe("/invitations/received");
  expect(screen.queryByRole("button")).toBeNull();
  await act(async()=>deliver(Response.json({ok:true,destination:"/mentor-os"})));
  expect(push).not.toHaveBeenCalled();
  expect(submit).toHaveBeenCalledTimes(1);
});
it("binds the reply to this exact invitation",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({ok:true,destination:"/mentor-os",
    activationState:"pending_validation",validationRequestId:"fixture-validation",invitation:{...mentor,token:"different"}})));
  render(<Invite/>);
  await choose();
  expect(push).not.toHaveBeenCalled();
});
it("keeps the login handoff when browser storage is disabled",async()=>{
  user.mockResolvedValueOnce({data:{user:null}});
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new Error("disabled");});
  render(<Invite/>);
  await choose();
  expect(push).toHaveBeenCalledWith("/login?invite=inbox");
});

it.each([
  {invitee_email:"other@example.invalid"},
  {status:"withdrawn"},
  {destination:"/family-os"},
])("blocks a mismatched invitation before a claim %j",async change=>{
  const rpc=fixture("mentor",mentor,true,{invitee_email:"fixture@example.invalid",status:"pending",destination:"/mentor-os",...change});
  render(<Invite/>);
  await choose();
  expect(rpc).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});
it("does not submit if identity arrives after the sign-in timeout",async()=>{
  vi.useFakeTimers();
  let deliver!:(reply:object)=>void;
  user.mockReturnValueOnce(new Promise(resolve=>{deliver=resolve;}));
  const submit=vi.fn();
  vi.stubGlobal("fetch",submit);
  render(<Invite/>);
  await choose();
  await act(async()=>{await vi.advanceTimersByTimeAsync(120000);});
  await act(async()=>deliver({data:{user:{id:"fixture"}}}));
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("No decision was sent");
});
it("suppresses a second click while the first decision is pending",async()=>{
  let finish!:(r:Response)=>void;
  const submit=vi.fn(()=>new Promise<Response>(resolve=>{finish=resolve;}));
  vi.stubGlobal("fetch",submit);
  render(<Invite/>);
  await choose();
  await choose("Decline");
  expect(submit).toHaveBeenCalledTimes(1);
  await act(async()=>finish(Response.json({ok:false},{status:409})));
  expect(push).not.toHaveBeenCalled();
});

it.each(["fixture","another"])("respects account-addressed recruiting decisions for %s",async owner=>{
  const row={...mentor,relationship:"college_recruiter",activation_state:"active_relationship_only",destination:"/recruiting-os"};
  const rpc=fixture("college-coach",row,true,{invitee_user_id:owner,status:"pending",destination:row.destination,
    invitee_email:owner==="fixture"?"private-routing@playbook.invalid":"fixture@example.invalid"});
  render(<Invite/>);
  await choose();
  expect(rpc).toHaveBeenCalledTimes(owner==="fixture"?1:0);
  expect(push).toHaveBeenCalledTimes(owner==="fixture"?1:0);
});

it("invitation return avoids copying the locator to signup or storage",async()=>{
  render(<Invite/>);
  await choose("Create account first");
  expect(localStorage.getItem(INVITE_TOKEN_STORAGE_KEY)).toBeNull();
  expect(push).toHaveBeenCalledExactlyOnceWith("/login?mode=signup&invite=inbox");
});
