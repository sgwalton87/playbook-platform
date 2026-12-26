// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { POST as send } from "@/app/api/invitations/send/route";
import { afterEach } from "vitest";
vi.mock("@/lib/email",()=>({buildSupportInvitationEmail:()=>({}),sendPlaybookEmail:vi.fn()}));
afterEach(()=>vi.unstubAllEnvs());
import { GET, POST } from "@/app/api/invitations/manage/route";
const auth = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
const read=(offset=0)=>GET(new NextRequest("https://example.org/api/invitations/manage?view=pending&offset="+offset));

function setup(role:string, active:boolean|null=true, mode?:string){
  const q={ select:vi.fn(()=>q),eq:vi.fn(()=>q),order:vi.fn(()=>q),
    range:vi.fn(async()=>({data:Array.from({length:21},(_,id)=>({id}))})),
    limit:async()=>({data:["pending","withdrawn","accepted","declined"].map(status=>({status,invite_code:"PRIVATE"}))}),
    insert:vi.fn(async()=>({error:null})),
    maybeSingle:async()=>({data:{role,is_active:active,profile_mode:mode}}) };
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

function invite(){
  return send(new NextRequest("http://localhost/api/invitations/send",{method:"POST",body:JSON.stringify({
    relationship:"mentor",inviteeName:"Example",inviteeEmail:"sample@example.invalid"
  })}));
}
const list=()=>GET(new NextRequest("http://localhost/api/invitations/manage"));

it.each([["scholar",false], ["scholar",null], ["admin",true], ["founder",true]] as const)(
  "blocks list, paging and creation before accessing invitations for %s active=%s",async(role,active)=>{
    vi.stubEnv("SMTP_HOST","");
    const {from}=setup(role,active,"scholar");
    expect((await list()).status).toBe(403);
    expect((await read()).status).toBe(403);
    expect((await invite()).status).toBe(403);
    expect(from).not.toHaveBeenCalledWith("support_invitations");
  });
it("returns a private code only for pending invitations",async()=>{
  const {q}=setup("transition-youth");
  const response=await list();
  expect(q.select).toHaveBeenCalledWith("role,profile_mode,is_active");
  expect(q.eq).toHaveBeenCalledWith("scholar_id","self");
  const {invitations}=await response.json();
  expect(invitations.map((row:{invite_code:string|null})=>row.invite_code)).toEqual(["PRIVATE",null,null,null]);
});
it.each(["scholar","scholar_athlete","transition-youth"])("keeps %s creation private when delivery is unavailable",async role=>{
  vi.stubEnv("SMTP_HOST","");
  const {q}=setup(role);
  const result=await invite();
  expect(result.status).toBe(202);
  expect(q.select).toHaveBeenCalledWith("role,profile_mode,full_name,is_active");
  expect(q.insert).toHaveBeenCalledWith(expect.objectContaining({scholar_id:"self",status:"pending"}));
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(await result.json()).toMatchObject({ok:true,deliveryStatus:"failed"});
});

it.each([true,false,null])("requires an affirmative owner RPC result (%s) before confirming withdrawal",async data=>{
  const rpc=vi.fn(async()=>({data}));
  auth.mockResolvedValue({user:{id:"self"},supabase:{rpc}});
  const id="11111111-1111-4111-8111-111111111111";
  const response=await POST(new NextRequest("http://localhost/api/invitations/manage",{
    method:"POST",body:JSON.stringify({invitationId:id,action:"withdraw",scholarId:"ignored"})
  }));
  expect(rpc).toHaveBeenCalledWith("withdraw_own_support_invitation",{p_invitation_id:id});
  expect(response.status).toBe(data===true?200:409);
  expect((await response.json()).ok===true).toBe(data===true);
});
