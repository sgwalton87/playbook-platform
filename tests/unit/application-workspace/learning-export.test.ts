import { expect,it,vi } from "vitest";
import { GET } from "@/app/api/record/learning/route";
import { sourceRecord } from "@/lib/scholar/source-record";
import { generateResumeDraft } from "@/lib/portfolio/services/resume";
import { mapProfileToPortfolio } from "@/lib/portfolio/services/profile";
import { handleAchievementCreatedForTrust } from "@/lib/engines/trust/trustEngine";

const {current,report} = vi.hoisted(()=>({current:vi.fn(),report:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({requireUser:current}));
vi.mock("@/lib/repositories/trustRepository",()=>({createTrustReport:report}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{from:()=>({
  select(){return this;},eq(){return this;},is:async()=>({data:Array(12).fill({id:"entry"})}),
})}}));

it("keeps unknowns, source IDs and zero separate and excludes notes",()=>{
  expect(sourceRecord({}).activities).toEqual([]);
  expect(sourceRecord({activities:[{}, {id:4,hours:0,title:"Service",notes:"private"}]}).activities)
    .toEqual([{sourceId:null,name:null,hours:null},{sourceId:"4",hours:0,name:"Service"}]);
  const draft = generateResumeDraft(mapProfileToPortfolio({full_name:"Ada",dream_school:"private",pillars:["Art",{notes:"private"}]}));
  expect(draft.skills).toEqual(["Art"]);
  expect(JSON.stringify(draft)).not.toContain("private");
});

it("exports only the active learner's fields and rechecks authority after revocation",async()=>{
  const run = (query="")=>GET(new Request("https://example.org/api/record/learning"+query));
  current.mockResolvedValue({user:null});
  expect((await run()).status).toBe(401);
  let role="scholar";
  let revokeDuringRead=false;
  const reads:string[]=[];
  const from=(table:string)=>{
    const q={select:()=>q,eq:(column:string,id:string)=>{
      expect(id).toBe("owner");
      if (table!=="profiles") {expect(column).toBe("user_id");reads.push(table);if(revokeDuringRead) role="mentor";}
      return q;
    },maybeSingle:async()=>({data:{role,onboarding_completed:true}}),order:()=>q,
      limit:async()=>({data:[{id:"a",badge_name:"Art",notes:"private",evidence:"private",user_id:"owner"}]})};
    return q;
  };
  current.mockResolvedValue({user:{id:"owner"},supabase:{from,rpc:async()=>({data:[{id:"credential",standing:"withdrawn",standing_version:1,standing_since:"2026-12-18T10:00:00Z"}]})}});
  expect((await run("?user=other")).status).toBe(400);
  expect((await GET(new Request("https://example.org/api/record/learning",{headers:{"x-record-owner":"other"}}))).status).toBe(403);
  const result=await run();
  expect(result.status).toBe(200);
  expect(result.headers.get("content-disposition")).toContain("attachment");
  const output = await result.text();
  expect(output).not.toMatch(/private|owner/);
  expect(JSON.parse(output).credentials[0]).toMatchObject({standing:"withdrawn",standingVersion:1});
  role="mentor";
  expect((await run()).status).toBe(403);
  expect(reads).toHaveLength(2);
  role="scholar";
  revokeDuringRead=true;
  const revoked=await run();
  expect(revoked.status).toBe(403);
  expect(revoked.headers.get("content-disposition")).toBeNull();
  expect(revoked.headers.get("cache-control")).toContain("no-store");
  expect(await revoked.text()).not.toContain("Art");
});

it("never treats self-reported volume as issuer verification",async()=>{
  await handleAchievementCreatedForTrust({recordId:"record",profileId:"learner"});
  expect(report).toHaveBeenCalledWith(expect.objectContaining({trustLevel:"achievement"}));
});
