import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import PendingPage from "@/app/pending/page";
import {PLAYBOOK_ROLES} from "@/lib/roles/registry";

type Listener = (event:string, session:{user:{id:string}} | null)=>void;
const api=vi.hoisted(()=>({
  user:vi.fn(), single:vi.fn(), select:vi.fn(), logout:vi.fn(),
  router:{replace:vi.fn()}, listeners:new Set<Listener>(),
}));
vi.mock("next/navigation",()=>({useRouter:()=>api.router}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{ getUser:api.user, signOut:api.logout, onAuthStateChange:(fn:Listener)=>{
    api.listeners.add(fn);
    return {data:{subscription:{unsubscribe:()=>api.listeners.delete(fn)}}};
  }},
  from:()=>({select:api.select}),
}}));
const owner={id:"fixture",role:"counselor",profile_mode:null,is_active:true,
  verification_status:"pending",onboarding_completed:true,first_name:"Fixture"};
function profile(changes:Record<string,unknown>={}){
  api.single.mockResolvedValue({data:{...owner,...changes}});
}
beforeEach(()=>{
  vi.resetAllMocks();
  api.user.mockResolvedValue({data:{user:{id:owner.id}}});
  api.select.mockReturnValue({eq:()=>({single:api.single})});
  profile();
});
afterEach(()=>{cleanup();expect(api.listeners.size).toBe(0)});
async function destination(url:string){
  await waitFor(()=>expect(api.router.replace).toHaveBeenCalledWith(url),{timeout:400});
  expect(api.router.replace).toHaveBeenCalledTimes(1);
}
for(const [role,definition] of Object.entries(PLAYBOOK_ROLES)){
  it("resumes the approved "+role+" destination",async()=>{
    profile({role,verification_status:"approved"});
    render(<PendingPage/>);
    await destination(definition.osRoute);
  });
}
for(const change of [{id:"other"},{is_active:false},{is_active:null},{role:"unknown"},
  {role:null,requested_role:"scholar"},{role:"admin",profile_mode:"scholar"},{role:"founder",profile_mode:"coach"}]){
  it("blocks an unsafe approval "+JSON.stringify(change),async()=>{
    profile({...change,verification_status:"approved"});
    render(<PendingPage/>);
    await destination("/login?error=role_mismatch");
  });
}
it("resumes unfinished onboarding after approval",async()=>{
  profile({verification_status:"approved",onboarding_completed:false});
  render(<PendingPage/>);
  await destination("/start?first=1&role=high-school-counselor");
});
it("uses the current profile on demand, without polling or requesting private answers",async()=>{
  render(<PendingPage/>);
  await screen.findByText(/High School Counselor verification pending/);
  expect(api.select.mock.calls[0][0]).not.toMatch(/\*|onboarding_data|requested_role/);
  expect(api.single).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("link",{name:/Browse courses/}).getAttribute("href")).toBe("/courses");
  profile({role:"recruiter",verification_status:"approved"});
  fireEvent.click(screen.getByRole("button",{name:/check status/i}));
  await destination("/recruiting-os");
  expect(api.single).toHaveBeenCalledTimes(2);
});
it("removes prior account information on session replacement",async()=>{
  render(<PendingPage/>);
  await screen.findByText(/Almost there/);
  act(()=>api.listeners.forEach(fn=>fn("SIGNED_IN",{user:{id:"other"}})));
  await destination("/login");
  expect(screen.queryByText(/Fixture/)).toBeNull();
});
it("ignores late approval after sign-out",async()=>{
  api.single.mockImplementation(async()=>{
    api.listeners.forEach(fn=>fn("SIGNED_OUT",null));
    return {data:{...owner,verification_status:"approved"}};
  });
  render(<PendingPage/>);
  await destination("/login");
});
it("allows recovery after a temporary read failure without exposing internal errors",async()=>{
  api.single.mockResolvedValueOnce({data:null,error:{message:"private backend"}});
  render(<PendingPage/>);
  await screen.findByRole("alert");
  expect(screen.queryByText(/private backend/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/try again/i}));
  await screen.findByText(/Almost there/);
  expect(api.router.replace).not.toHaveBeenCalled();
});
it("provides the verification contact and sign-out even after rejection",async()=>{
  profile({verification_status:"rejected"});
  render(<PendingPage/>);
  await screen.findByText("Verification denied");
  expect(screen.getByRole("link",{name:/contact/i}).getAttribute("href")).toBe("mailto:onboarding@playbookseriesinc.org");
  expect(screen.queryByText(/Browse courses/)).toBeNull();
  api.logout.mockResolvedValue({error:null});
  fireEvent.click(screen.getByRole("button",{name:/sign out/i}));
  await destination("/login");
});
it("keeps the session visible on logout failure and omits invalid countdowns",async()=>{
  profile({verification_expires_at:"invalid"});
  api.logout.mockResolvedValue({error:{message:"internal error"}});
  render(<PendingPage/>);
  await screen.findByText(/Almost there/);
  expect(screen.queryByText("NaN")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/sign out/i}));
  expect((await screen.findByRole("alert")).textContent).toMatch(/sign you out/i);
  expect(api.router.replace).not.toHaveBeenCalled();
});
