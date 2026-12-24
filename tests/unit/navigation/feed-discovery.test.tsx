import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Shell from "@/components/shell/UnifiedAppShell";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { getRoleNavigation } from "@/lib/navigation";

const fake = vi.hoisted(() => ({path:'/profile',user:vi.fn(),profile:vi.fn(),router:{back:vi.fn()}}));
vi.mock("next/navigation",()=>({usePathname:()=>fake.path,useRouter:()=>fake.router}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{getUser:fake.user},
  from:()=>({select:()=>({eq:()=>({maybeSingle:fake.profile})})}),
}}));
vi.mock("@/components/guided/RoleJourneyDashboard",()=>({default:()=>null}));
vi.mock("@/components/shell/ActiveScholarContextSelector",()=>({default:()=>null}));
vi.mock("@/components/brand/PlaybookLogo",()=>({default:()=>null}));
vi.mock("@/components/ProfileAvatar",()=>({default:()=>null}));
vi.mock("@/lib/auth/logout",()=>({logout:vi.fn()}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.resetAllMocks();});

async function open(role:string,active=true,mode:string|null=null) {
  fake.path="/profile";
  fake.user.mockResolvedValue({data:{user:{id:"fixture"}}});
  fake.profile.mockResolvedValue({data:{id:"fixture",role,is_active:active,profile_mode:mode}});
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({})));
  const view=render(<Shell><div>Fixture</div></Shell>);
  await screen.findByLabelText(active?"Live context current":"Live context unavailable");
  return view;
}

const roles=[...Object.keys(PLAYBOOK_ROLES),"founder","admin"];
it("covers all 17 operating systems",()=>expect(new Set(roles).size).toBe(17));

it.each(roles)("keeps the correct Feed destination discoverable for %s",async role=>{
  await open(role);
  const scholar=role==="scholar"||role==="scholar-athlete";
  const destination=scholar?"/feed":"/news";
  const side=screen.getByRole("complementary");
  const primary=screen.getByRole("navigation",{name:"Primary mobile navigation"});
  const links=(node:HTMLElement)=>Array.from(node.querySelectorAll("a"),a=>a.pathname+a.search+a.hash);
  expect(links(side).filter(x=>["/feed","/news"].includes(x))).toEqual([destination]);
  expect(links(primary)).toContain("/profile");
  expect(links(primary).length).toBeLessThanOrEqual(5);
  expect(links(side).filter(x=>x==="/home")).toHaveLength(1);
  expect(links(primary)).not.toContain("/home");
  expect(document.querySelector('details nav a[href="/home"]')?.textContent).toBe("Ask Playbook");
  if(scholar)expect(links(primary)[1]).toBe("/feed");
  else {
    expect(links(primary)).not.toContain("/feed");
    fireEvent.click(screen.getByText("More tools"));
    const nav=screen.getByRole("navigation",{name:"More tools"});
    expect(within(nav).getByRole("link",{name:"Public news"})).toHaveProperty("pathname","/news");
    expect(links(nav).filter(path=>links(primary).includes(path))).toEqual([]);
    expect(links(nav)).not.toContain("/feed");
  }
  if(!["admin","founder"].includes(role))expect(links(side)).not.toContain("/admin");
});

it("never derives a Feed link from an inactive account's saved mode",async()=>{
  await open("mentor",false,"scholar");
  expect(document.querySelector('a[href="/feed"], a[href="/news"]')).toBeNull();
});
it("leaves unresolved roles on setup",()=>{
  expect(getRoleNavigation(null,"unknown").items.map(i=>i.href)).not.toContain("/news");
});
it.each(["expired","mismatch","offline"])("clears prior operator links when identity is %s",async state=>{
  const view=await open("admin");
  expect(document.querySelector('a[href="/admin"]')).toBeTruthy();
  if(state==="expired")fake.user.mockResolvedValue({data:{user:null}});
  if(state==="mismatch")fake.profile.mockResolvedValue({data:{id:"other",role:"admin",is_active:true}});
  if(state==="offline")fake.user.mockRejectedValue(new Error("offline"));
  fake.path="/messages";
  view.rerender(<Shell><div>Next</div></Shell>);
  await screen.findByLabelText("Live context unavailable");
  expect(document.querySelector('a[href^="/admin"], a[href="/news"]')).toBeNull();
  expect(screen.queryByText("All caught up")).toBeNull();
});
