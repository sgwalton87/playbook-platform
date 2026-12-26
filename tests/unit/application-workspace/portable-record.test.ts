// @vitest-environment node
import {expect,it,vi} from "vitest";
import {GET,POST} from "@/app/api/record/export/route";
const current=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:current}));
const get=(suffix="")=>GET(new Request("https://example.org/api/record/export"+suffix));
function setup(mode="normal", rpc=vi.fn()){
  let checks=0,parents=0;
  const filters:string[]=[];
  const from=(table:string)=>{
    let after="", fields:string[]=[];
    const q={select:(projection:string)=>{fields=projection.split(",");return q;},order:()=>q,limit:()=>q,
      eq:(key:string,id:string)=>{filters.push(table+"."+key+"="+id);return q;},
      gt:(_:string,value:string)=>{after=value;return q;},
      is:(key:string)=>{filters.push(table+"."+key);return q;},
      single:async()=>({data:{full_name:"王小明 Школа"}}),
      maybeSingle:async()=>({data:{id:"owner",is_active:true,role:++checks===2 && mode==="revoked"?"mentor":"scholar",onboarding_completed:true}}),
      then:(finish:(result:unknown)=>void)=>{
        const resolve=(result:{data?:unknown[],error?:unknown,count?:number|null})=>
          finish({count:result.data?.length,...result});
        if(table==="achievements" && mode.startsWith("capped-")) {
          if(!after) return resolve({data:[{id:"a",title:"First"}],count:2});
          expect(after).toBe("a");
          if(mode==="capped-empty") return resolve({data:[],count:1});
          if(mode==="capped-repeat") return resolve({data:[{id:"a",title:"First"}],count:1});
          return resolve({data:[{id:"b",title:"Last"}],count:mode==="capped-drift"?2:1});
        }
        if(table==="playbook_records" && mode==="masked-duplicate")
          return resolve({data:[{id:"parent"}],count:2});
        if(table==="learning_credentials" && mode==="no-count")
          return resolve({data:[],count:null});
        if(table==="playbook_records") return resolve({data:mode==="empty" || (++parents===2 && mode==="removed") ?
          [] : [{id:"parent",summary:"Saved",updated_at:"t1"}]});
        if(mode==="missing" && table==="achievement_badges")return resolve({error:true});
        if(table==="resume_learning_proof")return resolve({data:[{
          id:"c",credential_name:"Leadership",issued_at:"2026-10-01T10:30:00Z",course_slug:"team",
          verification:"current",issuer:mode==="untrusted"?"Unknown":"Playbook Learning",outcome:"completed",evidence:"private",
        }]});
        if(table==="student_activities" && mode==="late-schema-change"){
          if(!after) return resolve({data:[{id:"a",activity_name:"Service",total_hours:1}],count:2});
          if(fields.includes("volunteer_hours"))
            return resolve({error:{code:"42703",message:"column volunteer_hours does not exist"}});
          return resolve({data:[{id:"b",activity_name:"Other",total_hours:2}]});
        }
        if(table==="student_activities" && mode==="missing-store")
          return resolve({error:{code:"PGRST205"}});
        const common={id:"x",notes:"private",evidence:"private",activity_name:"Music",total_hours:0};
        if(table==="learning_credentials" && mode==="same-title"){
          const cases=["leadership-one","leadership-two"].map((course_slug,i)=>({
            id:String(i),credential_name:"Leadership",issued_at:"2026-08-01",course_slug,
            evidence:"private",issuer:"unverified",user_id:"owner",
          }));
          return resolve({data:cases.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>fields.includes(key))))});
        }
        if(table==="student_activities" && mode==="hosted-hours" && fields.includes("volunteer_hours"))
          return resolve({error:{code:"42703",message:"column volunteer_hours does not exist"}});
        if(table==="student_activities" && (mode==="hosted-hours" || mode==="legacy-hours")){
          if(mode==="hosted-hours")
          expect(fields).toEqual(["id","activity_name","total_hours"]);
          const rows=[
            {id:"a",activity_name:"Legacy service",total_hours:null,volunteer_hours:4.5},
            {id:"b",activity_name:"Recorded zero",total_hours:0,volunteer_hours:8},
            {id:"c",activity_name:"Unreported",total_hours:null,volunteer_hours:null},
          ];
          return resolve({data:rows.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>fields.includes(key))))});
        }
        if(table==="achievements" && !after)return resolve({count:101,data:Array.from({length:100},(_,i)=>({...common,id:String(i+100)}))});
        resolve({data:[{...common,title:"Last"}]});
      }};
    return q;
  };
  current.mockResolvedValue({user:{id:"owner"},supabase:{from,rpc}});
  return filters;
}
it("downloads all pages with owner filters, zero hours and no raw private fields",async()=>{
  const filters=setup();
  const response=await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-disposition")).toContain("playbook-record.json");
  expect(response.headers.get("cache-control")).toContain("no-store");
  const data=await response.json();
  expect(data.achievements).toHaveLength(101);
  expect(data.activities[0]).toMatchObject({name:"Music",hours:0});
  expect(JSON.stringify(data)).not.toMatch(/private|owner|parent/);
  expect(filters).toEqual(expect.arrayContaining(["playbook_records.profile_id=owner","student_activities.student_id=owner",
    "achievement_badges.user_id=owner","achievements.record_id=parent","achievements.deleted_at"]));
});
it("reads only hosted activity columns and distinguishes zero from unknown hours",async()=>{
  setup("hosted-hours");
  const response=await get();
  expect(response.status).toBe(200);
  expect((await response.json()).activities).toEqual([
    {sourceId:"a",name:"Legacy service",hours:null},
    {sourceId:"b",name:"Recorded zero",hours:0},
    {sourceId:"c",name:"Unreported",hours:null},
  ]);
});
it.each([["revoked",403],["removed",409],["missing",503]] as const)("withholds incomplete exports on %s",async(mode,status)=>{
  setup(mode);
  const result=await get();
  expect(result.status).toBe(status);
  expect(result.headers.has("content-disposition")).toBe(false);
});
it("requires sign-in, disallows owner override and supports an empty Record",async()=>{
  current.mockResolvedValue({user:null});
  expect((await get()).status).toBe(401);
  setup("empty");
  expect((await get("?owner=other")).status).toBe(400);
  expect(await (await get()).json()).toMatchObject({summary:null,achievements:[]});
});
it("never exports a newly signed-in account into the previous account view",async()=>{
  const filters=setup();
  const result=await GET(new Request("https://example.org/api/record/export",{headers:{"x-record-owner":"other"}}));
  expect(result.status).toBe(403);
  expect(filters).toHaveLength(0);
  expect(result.headers.has("content-disposition")).toBe(false);
});

it("distinguishes same-day credentials without disclosing raw evidence or inventing an issuer",async()=>{
  const filters=setup("same-title");
  const data=await (await get()).json();
  expect(filters).toContain("learning_credentials.user_id=owner");
  expect(data.credentials).toEqual(["leadership-one","leadership-two"].map((courseSlug,i)=>({
    sourceId:String(i),name:"Leadership",issuedAt:"2026-08-01",courseSlug,
  })));
});

it("opens an unofficial copy only for the active learner and refuses seal overrides",async()=>{
  const post=(params:Record<string,string>={})=>POST(new Request("https://example.org/api/record/export",{
    method:"POST",body:new URLSearchParams({mode:"inline",owner:"owner",...params}),
  }));
  setup("empty");
  expect((await post({seal:"true"})).status).toBe(400);
  expect((await post({mode:"official"})).status).toBe(400);
  expect((await post({owner:"other"})).status).toBe(403);
  setup("revoked");
  expect((await post()).status).toBe(403);
  setup("empty");
  const response=await post();
  expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(response.headers.get("content-disposition")).toBe('inline; filename="digital-scholar-record-unofficial.pdf"');
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(Buffer.from(await response.arrayBuffer()).subarray(0,5).toString()).toBe("%PDF-");
});

it("exports legacy volunteer hours without overriding a reported zero or an unknown amount",async()=>{
  setup("legacy-hours");
  const response=await get();
  expect(response.status).toBe(200);
  expect((await response.json()).activities).toEqual([
    {sourceId:"a",name:"Legacy service",hours:4.5},
    {sourceId:"b",name:"Recorded zero",hours:0},
    {sourceId:"c",name:"Unreported",hours:null},
  ]);
});

it("limits résumé evidence to the current owner and allowlisted proof fields",async()=>{
  const resume=(owner:string)=>GET(new Request("https://example.org/api/record/export",{
    headers:{"x-record-owner":owner,"x-record-purpose":"resume"},
  }));
  const filters=setup();
  expect((await resume("peer")).status).toBe(403);
  const result=await (await resume("owner")).json();
  expect(filters).toContain("resume_learning_proof.user_id=owner");
  expect(result.credentials).toEqual([{sourceId:"c",name:"Leadership",issuedAt:"2026-10-01T10:30:00Z",
    courseSlug:"team",issuer:"Playbook Learning",verification:"current",outcome:"completed"}]);
  expect(JSON.stringify(result)).not.toContain("private");
  expect(result).not.toHaveProperty("activities");
  setup("revoked");
  expect((await resume("owner")).status).toBe(403);
  setup("untrusted");
  expect((await resume("owner")).status).toBe(503);
});

it.each([
  {name:"confirmed absent",data:true,error:null,status:200},
  {name:"present but unavailable",data:false,error:null,status:503},
  {name:"unknown",data:null,error:null,status:503},
  {name:"confirmation failed",data:true,error:{message:"unavailable"},status:503},
])("checks optional activity storage when $name",async({data,error,status})=>{
  const rpc=vi.fn().mockResolvedValue({data,error});
  setup("missing-store",rpc);
  const response=await get();
  expect(rpc).toHaveBeenCalledWith("record_activity_store_absent");
  expect(response.status).toBe(status);
  if(status===200) expect((await response.json()).activities).toEqual([]);
});

it("continues through a server cap below the requested export page size",async()=>{
  setup("capped-page");
  const result=await get();
  expect(result.status).toBe(200);
  expect((await result.json()).achievements).toHaveLength(2);
});

it.each(["capped-drift","capped-empty","capped-repeat","no-count","late-schema-change","masked-duplicate"])(
  "withholds the download on %s",async mode=>{
    setup(mode);
    const result=await get();
    expect(result.status).toBe(mode==="masked-duplicate"?409:503);
    expect(result.headers.has("content-disposition")).toBe(false);
  });
