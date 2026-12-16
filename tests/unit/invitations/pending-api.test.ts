// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET } from "@/app/api/invitations/manage/route";
const auth = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
const read=(offset=0)=>GET(new NextRequest("https://example.org/api/invitations/manage?view=pending&offset="+offset));

function setup(role:string){
  const q={ select:vi.fn(()=>q),eq:vi.fn(()=>q),order:vi.fn(()=>q),
    range:vi.fn(async()=>({data:Array.from({length:21},(_,id)=>({id}))})),
    maybeSingle:async()=>({data:{role}}) };
  const from=vi.fn(()=>q);
  auth.mockResolvedValue({user:{id:"self"},supabase:{from}});
  return {q,from};
}

it("filters by owner and pending status before paging and omits invitation secrets",async()=>{
  const {q}=setup("scholar-athlete");
  const res=await read(20);
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(q.select).toHaveBeenCalledWith("id,invitee_name,invitee_email,relationship,created_at");
  expect(q.eq).toHaveBeenCalledWith("scholar_id","self");
  expect(q.eq).toHaveBeenCalledWith("status","pending");
  expect(q.range).toHaveBeenCalledWith(20,40);
  const data=await res.json();
  expect(data.invitations).toHaveLength(20);
  expect(data.more).toBe(true);
});
it("denies anonymous, wrong-role and invalid paging requests before reading invitations",async()=>{
  auth.mockResolvedValueOnce({user:null});
  expect((await read()).status).toBe(401);
  const {from}=setup("mentor");
  expect((await read()).status).toBe(403);
  expect(from).not.toHaveBeenCalledWith("support_invitations");
  const scholar=setup("scholar");
  expect((await read(-1)).status).toBe(400);
  expect(scholar.from).not.toHaveBeenCalledWith("support_invitations");
});
