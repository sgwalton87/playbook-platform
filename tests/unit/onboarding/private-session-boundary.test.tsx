import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import React, {useState} from "react";
import {act,fireEvent,render,screen,cleanup} from "@testing-library/react";
import {beforeEach,afterEach,expect,it,vi} from "vitest";
import SessionGuard from "@/components/auth/SessionGuard";
const auth=vi.hoisted(()=>({getUser:vi.fn(),onAuthStateChange:vi.fn(),path:"/record"}));
const profile=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth,from:()=>({select:()=>({eq:(_:string,id:string)=>({maybeSingle:()=>profile(id)})})})}}));
beforeEach(()=>{profile.mockResolvedValue({data:{role:"scholar",onboarding_completed:true}});});
vi.mock("next/navigation",()=>({usePathname:()=>auth.path}));
afterEach(()=>{cleanup();vi.resetAllMocks();localStorage.clear();});

function Draft(){
  const [value,setValue]=useState("");
  return <input aria-label="Draft" value={value} onChange={e=>setValue(e.target.value)} />;
}

it.each(["/record","/profile","/transcript","/dashboard","/messages","/studio","/login/private","/request-center/account","/request-center/contributor","/admin/correspondence"])("holds %s until identity is verified and discards the previous account",async path=>{
  auth.path=path;
  let change!:(event:string,session:object|null)=>void;
  auth.onAuthStateChange.mockImplementation(fn=>{change=fn;return {data:{subscription:{unsubscribe:vi.fn()}}};});
  const user=(id:string)=>({user:{id}});
  let finish!:(result:object)=>void;
  auth.getUser.mockResolvedValueOnce({data:user("one")}).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}))
    .mockResolvedValueOnce({data:user("three")});
  render(<SessionGuard><Draft/></SessionGuard>);
  expect(screen.queryByLabelText("Draft")).toBeNull();
  fireEvent.change(await screen.findByLabelText("Draft"),{target:{value:"private"}});
  await act(async()=>change("SIGNED_IN",user("two")));
  expect(screen.queryByLabelText("Draft")).toBeNull();
  await act(async()=>{change("SIGNED_IN",user("three"));finish({data:user("two")});});
  expect(await screen.findByLabelText("Draft")).toHaveProperty("value","");
  expect(auth.getUser).toHaveBeenCalledTimes(3);
});
it.each(["/","/about","/news","/preview","/invite/example","/login","/auth/callback","/reset-password","/check-email"])("keeps %s accessible",path=>{
  auth.path=path;
  render(<SessionGuard><Draft/></SessionGuard>);
  expect(screen.getByLabelText("Draft")).toBeTruthy();
  expect(auth.getUser).not.toHaveBeenCalled();
});

function signIn(path:string) {
  auth.path=path;
  auth.onAuthStateChange.mockReturnValue({data:{subscription:{unsubscribe:vi.fn()}}});
  auth.getUser.mockResolvedValue({data:{user:{id:"verified"}}});
  render(<SessionGuard><Draft/></SessionGuard>);
}

it.each(["/record","/transcript","/record/","/transcript/"])("keeps partner accounts out of learner forms at %s",async path=>{
  profile.mockResolvedValue({data:{role:"scholar",profile_mode:"brand-partner",onboarding_completed:true}});
  signIn(path);
  expect(await screen.findByText("Return to Brand Partner OS")).toHaveProperty("pathname","/brand-partner-os");
  expect(screen.getByText("Review my issuer assignments")).toHaveProperty("pathname","/record/issuer");
  expect(screen.queryByLabelText("Draft")).toBeNull();
  expect(profile).toHaveBeenCalledWith("verified");
});
it("leaves the independent issuer route available",async()=>{
  signIn("/record/issuer");
  expect(await screen.findByLabelText("Draft")).toBeTruthy();
  expect(profile).not.toHaveBeenCalled();
});
it("offers onboarding without showing private controls",async()=>{
  profile.mockResolvedValue({data:{role:"scholar-athlete",onboarding_completed:false}});
  signIn("/record");
  expect(await screen.findByText("Continue onboarding")).toHaveProperty("pathname","/start");
  expect(screen.queryByLabelText("Draft")).toBeNull();
});
it("requires a recognized role and retries a failed lookup without exposing data",async()=>{
  profile.mockResolvedValueOnce({data:{role:"unknown",onboarding_completed:true}});
  signIn("/transcript");
  const retry=await screen.findByText("Try again");
  expect(screen.queryByLabelText("Draft")).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByLabelText("Draft")).toBeTruthy();
});

it.each(Object.keys(PLAYBOOK_ROLES))("shows learner controls only to eligible accounts for role %s",async role=>{
  profile.mockResolvedValue({data:{role,onboarding_completed:true}});
  signIn("/record");
  if (["scholar","scholar-athlete","transition-youth"].includes(role)) {
    expect(await screen.findByLabelText("Draft")).toBeTruthy();
  } else {
    expect(await screen.findByText("This page is for learner accounts")).toBeTruthy();
    expect(screen.queryByLabelText("Draft")).toBeNull();
  }
});
