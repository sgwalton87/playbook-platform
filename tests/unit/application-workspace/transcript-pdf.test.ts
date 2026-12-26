// @vitest-environment node
import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/record/transcript/route";

const current = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({requireUser:current}));

function run(mode="inline", owner="learner") {
  return POST(new Request("https://example.org/api/record/transcript", {
    method:"POST",body:new URLSearchParams({owner,mode}),
  }));
}

function session(revoke=false, failRead=false, pageFailure="") {
  let checks=0;
  function from(table:string) {
    const query = {
      select:()=>query,
      eq(column:string,id:string) {
        expect(id).toBe("learner");
        expect(column).toBe(table==="profiles"?"id":table==="student_activities"?"student_id":"user_id");
        return query;
      },
      maybeSingle:()=>({data:{id:"learner",is_active:true,role:++checks>1 && revoke?"mentor":"scholar",onboarding_completed:true}}),
      single:()=>({data:{full_name:"Example Student",school:"Sample School",gpa:0}}),
      order:()=>query,
      range(start:number) {
        if(failRead || (start && pageFailure===table)) return {data:null,error:{code:"PGRST205"}};
        if(table==="ag_progress") return {error:null,count:1,data:[{id:"ag",subject:"B",years_completed:1,courses_taken:["English"]}]};
        const id=String(start);
        return {error:null,count:2,data:[table==="learning_credentials"
          ? {id,credential_name:"Writing",course_slug:"writing-"+id}
          : {id,activity_name:"Reading"}]};
      },
      data:table==="learning_credentials"?[{credential_name:"Writing",course_slug:"writing"}]:[],
      error:failRead,
    };
    return query;
  }
  current.mockResolvedValue({user:{id:"learner"},supabase:{from,rpc:async()=>({data:true})}});
}

it.each(["inline","attachment"])("renders a private %s PDF", async mode=>{
  session();
  const result=await run(mode);
  expect(result.status).toBe(200);
  expect(result.headers.get("content-type")).toBe("application/pdf");
  expect(result.headers.get("content-disposition")).toBe(mode+'; filename="playbook-transcript.pdf"');
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  const bytes=Buffer.from(await result.arrayBuffer()).toString("latin1");
  expect(bytes.startsWith("%PDF-")).toBe(true);
  expect(bytes.trimEnd().endsWith("%%EOF")).toBe(true);
});

it("blocks signed-out, switched, invalid, incomplete and revoked requests",async()=>{
  current.mockResolvedValue({user:null});
  expect((await run()).status).toBe(401);
  session();
  expect((await run("inline","someone-else")).status).toBe(403);
  expect((await run("unknown")).status).toBe(400);
  session(false,true);
  expect((await run()).status).toBe(503);
  session(true);
  expect((await run()).status).toBe(403);
});

it.each(["student_activities","learning_credentials"])("does not issue a partial PDF after %s page two fails",async table=>{
  session(false,false,table);
  const result=await run();
  expect(result.status).toBe(503);
  expect(result.headers.get("cache-control")).toBe("private, no-store");
});
