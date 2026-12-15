// @vitest-environment node
import {createClient} from "@supabase/supabase-js";
import {expect,it,vi} from "vitest";
import {GET} from "@/app/api/support-network/summary/route";

const auth=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));

it("sends a JSON array for helper counts using the installed Supabase client",async()=>{
  const requests:URL[]=[];
  const client=createClient("https://example.invalid","local-test",{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:async(input,init)=>{
      const url=new URL(String(input));
      if(url.pathname.endsWith("/profiles"))
        return Response.json({role:"scholar-athlete",onboarding_completed:true});
      requests.push(url);
      if(init?.method!=="HEAD")return new Response(null,{status:400});
      return new Response(null,{headers:{"Content-Range":"*/0"}});
    }}
  });
  auth.mockResolvedValue({user:{id:"owner"},supabase:client});
  const response=await GET(new Request("https://example.invalid/api/support-network/summary"));
  expect(requests).toHaveLength(3);
  const helpers=requests.filter(url=>url.searchParams.has("permissions"));
  expect(helpers).toHaveLength(1);
  expect(helpers[0].searchParams.get("permissions")).toBe('cs.["support_tasks"]');
  expect(helpers[0].searchParams.get("scholar_id")).toBe("eq.owner");
  expect(helpers[0].searchParams.get("ended_at")).toBe("is.null");
  expect(await response.json()).toEqual({version:1,active:0,pending:0,helpers:0,requestsAvailable:false});
});
