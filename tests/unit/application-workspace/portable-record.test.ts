// @vitest-environment node
import {expect,it,vi} from "vitest";
import {GET} from "@/app/api/record/export/route";
const current=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:current}));
const get=(suffix="")=>GET(new Request("https://example.org/api/record/export"+suffix));
function setup(mode="normal"){
  let checks=0,parents=0;
  const filters:string[]=[];
  const from=(table:string)=>{
    let after="", fields:string[]=[];
    const q={select:(projection:string)=>{fields=projection.split(",");return q;},order:()=>q,limit:()=>q,
      eq:(key:string,id:string)=>{filters.push(table+"."+key+"="+id);return q;},
      gt:(_:string,value:string)=>{after=value;return q;},
      is:(key:string)=>{filters.push(table+"."+key);return q;},
      maybeSingle:async()=>({data:{role:++checks===2 && mode==="revoked"?"mentor":"scholar",onboarding_completed:true}}),
      then:(resolve:(result:unknown)=>void)=>{
        if(table==="playbook_records") return resolve({data:mode==="empty" || (++parents===2 && mode==="removed") ?
          [] : [{id:"parent",summary:"Saved",updated_at:"t1"}]});
        if(mode==="missing" && table==="achievement_badges")return resolve({error:true});
        const common={id:"x",notes:"private",evidence:"private",activity_name:"Music",total_hours:0};
        if(table==="learning_credentials" && mode==="same-title"){
          const cases=["leadership-one","leadership-two"].map((course_slug,i)=>({
            id:String(i),credential_name:"Leadership",issued_at:"2026-08-01",course_slug,
            evidence:"private",issuer:"unverified",user_id:"owner",
          }));
          return resolve({data:cases.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>fields.includes(key))))});
        }
        if(table==="student_activities" && mode==="hosted-hours"){
          expect(fields).toEqual(["id","activity_name","total_hours"]);
          const rows=[
            {id:"a",activity_name:"Legacy service",total_hours:null,volunteer_hours:4.5},
            {id:"b",activity_name:"Recorded zero",total_hours:0,volunteer_hours:8},
            {id:"c",activity_name:"Unreported",total_hours:null,volunteer_hours:null},
          ];
          return resolve({data:rows.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>fields.includes(key))))});
        }
        if(table==="achievements" && !after)return resolve({data:Array.from({length:100},(_,i)=>({...common,id:String(i+100)}))});
        resolve({data:[{...common,title:"Last"}]});
      }};
    return q;
  };
  current.mockResolvedValue({user:{id:"owner"},supabase:{from}});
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
