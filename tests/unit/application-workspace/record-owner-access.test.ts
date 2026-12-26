// @vitest-environment node
import {expect,it,vi} from "vitest";
import {GET as list, PATCH} from "@/app/api/record/achievements/route";
import {GET as evidence} from "@/app/api/record/evidence/route";
import {POST} from "@/app/api/record/achievement-command/route";

const session=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:session}));
const id=crypto.randomUUID();
const owner={id,role:"scholar",is_active:true,onboarding_completed:true};
const headers={"x-record-owner":id,"Content-Type":"application/json"};
const url="https://fixture.invalid/api/record/";
const action={requestId:crypto.randomUUID(),consent:true};
const requests={
  list:()=>list(new Request(url+"achievements",{headers})),
  evidence:()=>evidence(new Request(url+"evidence?achievement="+id,{headers})),
  revise:()=>PATCH(new Request(url+"achievements",{method:"PATCH",headers,
    body:JSON.stringify({...action,id,revision:"2026-12-25T00:00:00Z",title:"Science",description:"",remove:false})})),
  create:()=>POST(new Request(url+"achievement-command",{method:"POST",headers,
    body:JSON.stringify({...action,proposed:{title:"Science",category:"academic",description:"",evidenceTitle:"",evidenceUrl:"",reflection:""}})})),
};
function setup(){
  const db={
    from:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    is:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),
    maybeSingle:vi.fn().mockResolvedValue({data:owner}),
    limit:vi.fn().mockResolvedValue({data:[{id,title:"Private"}]}),
    rpc:vi.fn().mockImplementation(async(name:string)=>({data:name==="revise_achievement"?true:
      name==="save_reviewed_achievement"?{achievementId:id,recordId:id,created:true}:[{title:"Private"}]})),
  };
  session.mockResolvedValue({user:{id},supabase:db});
  return db;
}
for(const [label,run] of Object.entries(requests)){
  it(label+" permits an active onboarded owner",async()=>{
    setup();
    expect((await run()).status).toBe(200);
  });
  for(const change of [{is_active:false},{is_active:null},{id:"other"},{role:"admin",profile_mode:"scholar"}]){
    it(label+" rejects "+JSON.stringify(change)+" before reading or writing",async()=>{
      const db=setup();
      db.maybeSingle.mockResolvedValue({data:{...owner,...change}});
      const response=await run();
      expect([response.status,db.limit.mock.calls.length,db.rpc.mock.calls.length]).toEqual([403,0,0]);
      expect(await response.json()).toEqual({});
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    });
  }
}
for(const [label,run] of Object.entries({list:requests.list,evidence:requests.evidence})){
  for(const change of [{is_active:false},{role:"transition-youth"}]){
    it(label+" withholds results after "+JSON.stringify(change),async()=>{
      const db=setup();
      db.maybeSingle.mockResolvedValueOnce({data:owner}).mockResolvedValueOnce({data:{...owner,...change}});
      const result=await run();
      expect(db.limit.mock.calls.length+db.rpc.mock.calls.length).toBe(1);
      expect(result.status).toBe(403);
      expect(await result.json()).toEqual({});
    });
  }
}
