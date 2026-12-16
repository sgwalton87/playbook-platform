import {expect,it,vi} from "vitest";
import {sourceRecord} from "@/lib/scholar/source-record";
import {buildCanonicalAIProfile} from "@/lib/portfolio/ai-foundation";
import {getPortfolioByUsername} from "@/lib/portfolio/services/assembler";
const mocks=vi.hoisted(()=>({getUser:vi.fn(),from:vi.fn(),authority:vi.fn()}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth:mocks,from:mocks.from}}));
vi.mock("@/lib/auth/learner-authority",()=>({requireLearnerAuthority:mocks.authority}));

it("projects scalar and structured sources and preserves missing values",()=>{
  expect(sourceRecord({})).toMatchObject({profile:{sourceId:null},ap:[],creditsEarned:null});
  const row={id:7,name:"Math",credits:0,notes:"hidden"};
  const record=sourceRecord({rawProfile:row,semesterHistory:["Fall"],ap:[row],ib:[{}],
    dualEnrollment:["Art"],academicHonors:["Honor roll"],academicSummary:{creditsEarned:0},
    transcriptMetadata:{source:"school",verified:true,notes:"hidden"},badges:[{badges:row}]});
  expect(record).toMatchObject({profile:{sourceId:"7"},semesters:[{term:"Fall"}],ap:[{credits:0}],
    ib:[{credits:null}],dualEnrollment:[{name:"Art"}],honors:[{name:"Honor roll"}],
    creditsEarned:0,badges:[{name:"Math"}],transcript:{source:"school"}});
  expect(JSON.stringify(record)).not.toMatch(/hidden|verified/);
});
it("omits contacts and nested objects from derived profiles",()=>{
  const result=buildCanonicalAIProfile({portfolio:{identity:{id:"me",school:{notes:"hidden"},email:"hidden"},
    athletics:{sport:"Track",coachEmail:"hidden"},career:{desiredSalaryRange:"hidden"}}});
  expect(result.recruiting.athletics.sport).toBe("Track");
  expect(JSON.stringify(result)).not.toContain("hidden");
});
it("fails closed before reads and after a mid-read revocation",async()=>{
  mocks.getUser.mockResolvedValue({data:{user:{id:"owner"}}});
  mocks.authority.mockRejectedValueOnce(new Error()).mockResolvedValueOnce("scholar").mockRejectedValueOnce(new Error());
  expect(await getPortfolioByUsername("Ada")).toBeNull();
  expect(mocks.from).not.toHaveBeenCalled();
  const eq=vi.fn();
  const query={eq,select:()=>query,order:()=>query,or:()=>query,limit:()=>query,maybeSingle:()=>({data:{id:"owner"}})};
  eq.mockReturnValue(query); mocks.from.mockReturnValue(query);
  expect(await getPortfolioByUsername("Ada")).toBeNull();
  expect(eq).toHaveBeenCalledWith("id","owner");
  expect(eq).toHaveBeenCalledWith("student_id","owner");
  expect(mocks.authority).toHaveBeenCalledTimes(3);
});
