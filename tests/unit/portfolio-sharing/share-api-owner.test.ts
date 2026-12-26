// @vitest-environment node
import {NextRequest} from "next/server";
import {expect,it,vi} from "vitest";
import {GET,POST} from "@/app/api/portfolio/shares/route";

const session=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:session}));
const endpoint="https://example.invalid/api/portfolio/shares";
const owner={id:"example",role:"scholar",is_active:true,onboarding_completed:true};
const share={share_id:"b".repeat(64),status:"active",created_at:"2026-01-01T00:00:00Z",expires_at:null};
const create=(changes:object={})=>POST(new NextRequest(endpoint,{
  method:"POST",headers:{"Content-Type":"application/json"},
  body:JSON.stringify({scholarId:owner.id,targetUse:"nil",packet:{include_bio:true},...changes}),
}));
const history=(query="")=>GET(new NextRequest(endpoint+query));
function setup(){
  const profile=vi.fn().mockResolvedValue({data:owner});
  const order=vi.fn().mockResolvedValue({data:[{...share,scholar_id:owner.id,notes:"private"}]});
  const rpc=vi.fn().mockResolvedValue({data:[{...share,notes:"private"}]});
  const from=(table:string)=>({select:()=>({eq:()=>table==="profiles"?{maybeSingle:profile}:{order}})});
  session.mockResolvedValue({user:{id:owner.id},supabase:{from,rpc}});
  return {profile,order,rpc};
}
for(const [label,run] of Object.entries({history:()=>history(),create:()=>create()})){
  it(label+" serves only intended fields to active owners",async()=>{
    setup();
    const result=await run();
    expect(result.status).toBe(label==="history"?200:201);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    const text=await result.text();
    expect(text).toContain(share.share_id);
    expect(text).not.toContain("private");
  });
  for(const change of [{id:"other"},{is_active:false},{is_active:null},{role:"admin",profile_mode:"scholar"}]){
    it(label+" refuses "+JSON.stringify(change)+" before a private operation",async()=>{
      const {profile,order,rpc}=setup();
      profile.mockResolvedValue({data:{...owner,...change}});
      expect([(await run()).status,order.mock.calls.length,rpc.mock.calls.length]).toEqual([403,0,0]);
    });
  }
  it(label+" withholds results after a pathway change",async()=>{
    const {profile,rpc}=setup();
    profile.mockResolvedValueOnce({data:owner}).mockResolvedValue({data:{...owner,role:"transition-youth"}});
    const result=await run();
    expect(result.status).toBe(403);
    expect(await result.text()).not.toContain(share.share_id);
    expect(rpc.mock.calls.length).toBeLessThanOrEqual(1);
  });
  it(label+" hides transport errors without retrying",async()=>{
    const {rpc,order}=setup();
    const operation=label==="history"?order:rpc;
    operation.mockRejectedValueOnce(new Error("internal private details"));
    const result=await run();
    expect(result.status).toBe(503);
    expect(await result.text()).not.toContain("internal");
    expect(operation).toHaveBeenCalledOnce();
  });
}
it("rejects repeated owners before reading history",async()=>{
  const {order}=setup();
  expect((await history("?scholarId=example&scholarId=other")).status).toBe(403);
  expect(order).not.toHaveBeenCalled();
});
it("withholds all results on a mixed-owner history",async()=>{
  const {order}=setup();
  order.mockResolvedValue({data:[{...share,scholar_id:owner.id},{...share,scholar_id:"other"}]});
  const result=await history();
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain(share.share_id);
});
for(const [status,changes] of [
  [403,[{scholarId:["example"]},{scholarId:"other"},{scholarId:null}]],
  [409,[{targetUse:"college"}]],
  [400,[{targetUse:["nil"]},{packet:{include_bio:"false"}},{packet:{include_bio:false}},
    {packet:{private:true}},{expiresAt:"invalid"}]],
] as const){
  for(const change of changes) it("rejects "+JSON.stringify(change)+" before creation",async()=>{
    const {rpc}=setup();
    expect((await create(change)).status).toBe(status);
    expect(rpc).not.toHaveBeenCalled();
  });
}
for(const rows of [[{...share,share_id:"not-a-link"}],[share,share],[{...share,status:"revoked"}]]){
  it("withholds ambiguous or inactive creation results "+rows.length+rows[0].status,async()=>{
    const {rpc}=setup();
    rpc.mockResolvedValueOnce({data:rows});
    const result=await create();
    expect(result.status).toBe(503);
    expect(await result.text()).not.toContain("shareUrl");
    expect(rpc).toHaveBeenCalledOnce();
  });
}

it("requires an explicit account binding on creation",async()=>{
  const {rpc}=setup();
  expect((await create({scholarId:undefined})).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
});
for(const expiry of [null,"2099-01-03T00:00:00Z","2099-01-02T00:00:00+00:00"]){
  it("compares expiration instants before returning a link · "+expiry,async()=>{
    const {rpc}=setup();
    rpc.mockResolvedValueOnce({data:[{...share,expires_at:expiry}]});
    const result=await create({expiresAt:"2099-01-02T00:00:00Z"});
    const same=expiry==="2099-01-02T00:00:00+00:00";
    expect(result.status).toBe(same?201:503);
    expect((await result.text()).includes(share.share_id)).toBe(same);
    expect(rpc).toHaveBeenCalledOnce();
  });
}
