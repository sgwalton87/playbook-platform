// @vitest-environment node
import {NextRequest} from "next/server";
import {expect,it,vi} from "vitest";
import {GET,POST} from "@/app/api/verification/community-consent/route";
import {COMMUNITY_POLICY_VERSION as version} from "@/lib/trust/communityStandards";

const session = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:session}));
const time="2026-12-23T10:15:00.000Z";
const row={user_id:"maple",policy_version:version,accepted_at:time};
function fixture(data:unknown=row, saved:unknown=time){
  const maybeSingle=vi.fn().mockResolvedValue({data});
  const eq=vi.fn().mockReturnThis();
  const rpc=vi.fn().mockResolvedValue({data:saved});
  session.mockResolvedValue({user:{id:"maple"},supabase:{rpc,from:()=>({select:()=>({eq,maybeSingle})})}});
  return {rpc,eq,maybeSingle};
}
function post(change={}){
  return POST(new NextRequest("https://example.invalid/api/verification/community-consent",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({version,acknowledged:true,accountId:"maple",...change}),
  }));
}
it("returns an explicit pending state for a missing current row",async()=>{
  fixture(null);
  expect(await (await GET()).json()).toEqual({version,accountId:"maple",accepted:false,acceptedAt:null});
});
it.each([{...row,user_id:"pine"},{...row,policy_version:"retired"},{...row,accepted_at:null},
  {...row,accepted_at:"invalid"},{...row,accepted_at:"2026-02-30T10:00:00Z"}])("does not restore mismatched receipt %#",async data=>{
  fixture(data);
  expect((await GET()).status).toBe(503);
});
it.each([{accountId:"pine"},{accountId:null},{acknowledged:false},{version:"retired"},{extra:true}])(
  "prevents unexpected writes %#",async change=>{
    const {rpc}=fixture();
    const result=await post(change);
    expect([400,403]).toContain(result.status);
    expect(rpc).not.toHaveBeenCalled();
    expect(result.headers.get("cache-control")).toContain("no-store");
  });
it.each([null,"invalid","2026-12-23T10:14:00Z"])("requires a matching saved timestamp %#",async saved=>{
  const {rpc}=fixture(row,saved);
  expect((await post()).status).toBe(503);
  expect(rpc).toHaveBeenCalledOnce();
});
it("requires durable readback even after a successful write",async()=>{
  const {rpc}=fixture(null);
  expect((await post()).status).toBe(503);
  expect(rpc).toHaveBeenCalledOnce();
});
it("binds the receipt to the current account, version and instant",async()=>{
  const {eq,rpc}=fixture(row,"2026-12-23T02:15:00-08:00");
  expect(await (await post()).json()).toEqual({accountId:"maple",version,accepted:true,acceptedAt:time});
  expect(eq.mock.calls).toEqual([["user_id","maple"],["policy_version",version]]);
  expect(rpc).toHaveBeenCalledOnce();
});
it("contains transport failures without repeating a write",async()=>{
  const {rpc}=fixture();
  rpc.mockRejectedValueOnce(new Error("private detail"));
  const result=await post();
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain("private detail");
  expect(rpc).toHaveBeenCalledOnce();
});
it("requires sign-in for both operations",async()=>{
  session.mockResolvedValue({user:null});
  for(const result of [await GET(),await post()]){
    expect(result.status).toBe(401);
    expect(result.headers.get("cache-control")).toContain("no-store");
  }
});

it("does not round distinct receipt instants down to the same millisecond",async()=>{
  fixture({...row,accepted_at:"2026-12-23T10:15:00.000021Z"},"2026-12-23T10:15:00.000022Z");
  expect((await post()).status).toBe(503);
});
it("treats a failed status read as unknown, never as permission to write",async()=>{
  const {maybeSingle,rpc}=fixture();
  maybeSingle.mockResolvedValue({data:null,error:{message:"private detail"}});
  const result=await GET();
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain("private detail");
  expect(rpc).not.toHaveBeenCalled();
});
