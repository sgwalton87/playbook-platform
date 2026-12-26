import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/invitations/received/route";
import { POST } from "@/app/api/invitations/code/route";
import Inbox from "@/app/invitations/received/page";
import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";

const {auth,push}=vi.hoisted(()=>({auth:vi.fn(),push:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
vi.mock("next/navigation",()=>({useRouter:()=>({push})}));
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});
const address="case_one@example.invalid";
const token="a".repeat(64);
const code="ABCDEF123456";
const endpoint="http://localhost/api/invitations/";
function setup(role:string,active=true,count=1){
  const rows=Array.from({length:count},(_,n)=>({id:String(n),token:token+n,scholar_name:"Fixture "+n,
    relationship:"mentor",status:"pending",invitee_email:address,invitee_user_id:null as string|null,created_at:"2026-12-26T00:00:00Z"}));
  const q={select:()=>q,eq:vi.fn(()=>q),ilike:vi.fn(()=>q),or:vi.fn(()=>q),order:vi.fn(()=>q),
    limit:async (n:number)=>({data:rows.slice(0,n)}),
    range:async (a:number,b:number)=>({data:rows.slice(a,b+1)}),
    maybeSingle:async()=>({data:rows[0]})};
  const profile={select:()=>profile,eq:()=>profile,maybeSingle:async()=>({data:{role,is_active:active}})};
  const from=vi.fn((table:string)=>table==="profiles"?profile:q);
  auth.mockResolvedValue({user:{id:"fixture",email:address.toUpperCase()},supabase:{from}});
  const fetcher=vi.fn((url:string,init:RequestInit)=>init.method==="POST" ?
    POST(new NextRequest(endpoint+"code",{method:"POST",body:String(init.body)})):
    GET(new NextRequest("http://localhost"+url)));
  vi.stubGlobal("fetch",fetcher);
  return {rows,q,from,fetcher};
}
const read=(query="")=>GET(new NextRequest(endpoint+"received"+query));
const find=()=>POST(new NextRequest(endpoint+"code",{method:"POST",body:JSON.stringify({code})}));

it.each(PUBLIC_ONBOARDING_ROLES)("uses the signed-in %s workspace for return",async role=>{
  setup(role);
  render(<Inbox/>);
  await screen.findByText(/Fixture 0/);
  expect(screen.getAllByRole("link").map(a=>a.getAttribute("href"))).toEqual(["/invite/"+token+"0",PLAYBOOK_ROLES[role].osRoute]);
});
it("can reach older invitations and return without mixing pages",async()=>{
  const {q}=setup("mentor",true,31);
  render(<Inbox/>);
  await screen.findByText(/Fixture 0/);
  expect(screen.getAllByRole("article")).toHaveLength(30);
  fireEvent.click(screen.getByText("Older invitations"));
  await screen.findByText(/Fixture 30/);
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.queryByText("Older invitations")).toBeNull();
  fireEvent.click(screen.getByText("Newer invitations"));
  await screen.findByText(/Fixture 0/);
  expect(q.order).toHaveBeenCalledWith("id",{ascending:false});
});
it("keeps both lookups private and checks exact recipient after database filtering",async()=>{
  const {rows}=setup("family");
  rows[0].invitee_email="casexone@example.invalid";
  const list=await read();
  expect((await list.json()).invitations).toEqual([]);
  const result=await find();
  expect(result.status).toBe(404);
  for(const response of [list,result])expect(response.headers.get("cache-control")).toBe("private, no-store");
});
it.each(["?offset=-1","?offset=1.2","?offset=0&offset=30","?offset=Infinity"])("rejects invalid page %s",async query=>{
  setup("mentor");
  expect((await read(query)).status).toBe(400);
});
it.each([["mentor",false],["admin",true],["founder",true],["unknown",true]] as const)("withholds private invitations from %s active=%s",async(role,active)=>{
  const {from}=setup(role,active);
  for(const response of [await read(),await find()])expect(response.status).toBe(403);
  expect(from).not.toHaveBeenCalledWith("support_invitations");
});
it("looks up a code once and only opens review",async()=>{
  const {fetcher}=setup("mentor");
  render(<Inbox/>);
  await screen.findByText(/Fixture 0/);
  fireEvent.change(screen.getByLabelText(/invitation code/i),{target:{value:code.toLowerCase()}});
  fireEvent.click(screen.getByText("Find my invitation"));
  await screen.findByText(/Fixture 0/);
  expect(push).toHaveBeenCalledWith("/invite/"+token+"0");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("recovers a stalled inbox without showing an empty result",async()=>{
  vi.useFakeTimers();
  const {fetcher}=setup("mentor");
  fetcher.mockReturnValueOnce(new Promise(()=>{}));
  render(<Inbox/>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(120000);});
  expect(screen.queryByText(/No pending/)).toBeNull();
  await act(async()=>{fireEvent.click(screen.getByText("Check again"));});
  expect(screen.getByText(/Fixture 0/)).toBeTruthy();
});

it("includes the directory owner and never substitutes an email for a different account",async()=>{
  const {rows,q}=setup("college-coach",true,2);
  rows[0].invitee_user_id="fixture";
  rows[0].invitee_email="private-routing@playbook.invalid";
  rows[1].invitee_user_id="other";
  const response=await read();
  expect((await response.json()).invitations.map((i:{id:string})=>i.id)).toEqual(["0"]);
  expect(q.or).toHaveBeenCalledWith(expect.stringContaining("invitee_user_id.eq.fixture"));
  rows[0].invitee_user_id="other";
  rows[0].invitee_email=address;
  expect((await find()).status).toBe(404);
});
