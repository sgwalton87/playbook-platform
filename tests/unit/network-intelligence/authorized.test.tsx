import React from "react";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import Network from "@/components/network-intelligence/NetworkIntelligenceDashboard";
import {PLAYBOOK_ROLES} from "@/lib/roles/registry";
import {GET} from "@/app/api/support-network/summary/route";
const auth=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.unstubAllEnvs();});
const get=(suffix="")=>GET(new Request("https://example.org/api/support-network/summary"+suffix));
function setup(role:string,revoke=false){
 let checks=0;
 const reads:string[]=[];
 function from(table:string){
   const q={select:(fields:string,options:unknown)=>{
     if(table!=="profiles"){
       expect(fields).toBe("id");expect(options).toEqual({count:"exact",head:true});
       reads.push(table);
     }
     return q;
   },eq:(key:string,value:string)=>{
     if(key==="scholar_id")expect(value).toBe("owner");
     if(key==="status")expect(value).toBe(table==="support_invitations"?"pending":"active");
     return q;
   },is:(key:string,value:null)=>{expect([key,value]).toEqual(["ended_at",null]);return q;},
   contains:()=>q,maybeSingle:async()=>({data:{role:++checks===2&&revoke?"mentor":role,onboarding_completed:true}}),
   count:1,data:[{email:"secret"}]};
   return q;
 }
 auth.mockResolvedValue({user:{id:"owner"},supabase:{from}});
 return reads;
}
it.each(Object.keys(PLAYBOOK_ROLES))("limits %s to authorized counts",async role=>{
 vi.stubEnv("PBOS_SUPPORT_REQUEST_APPROVAL_ID","");
 const reads=setup(role);
 const ok=["scholar","scholar-athlete","transition-youth"].includes(role);
 const result=await get();
 expect(result.status).toBe(ok?200:403);
 expect(reads).toHaveLength(ok?3:0);
 expect(result.headers.get("cache-control")).toContain("no-store");
 if(ok)expect(await result.json()).toEqual({version:1,active:1,pending:1,helpers:1,requestsAvailable:false});
});
it("rejects anonymous, cross-owner and mid-request revocation",async()=>{
 auth.mockResolvedValue({user:null});
 expect((await get()).status).toBe(401);
 setup("scholar",true);
 expect((await get("?scholarId=other")).status).toBe(403);
 expect((await get()).status).toBe(403);
});
it("updates destinations when permissions change and never falls back to sample data",async()=>{
 const read=vi.fn().mockResolvedValueOnce(Response.json({version:1,active:1,pending:0,helpers:1,requestsAvailable:true}))
 .mockResolvedValueOnce(Response.json({version:1,active:0,pending:0,helpers:0}))
 .mockResolvedValueOnce(new Response(null,{status:403}));
 vi.stubGlobal("fetch",read);
 render(<Network/>);
 await screen.findByText("Plan a support request");
 expect(screen.getByText("Start a support request").getAttribute("href")).toBe("/application-workspaces?view=request");
 expect(read).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByText("Refresh network"));
 await screen.findByText("Start your support network");
 expect(screen.queryByText("Plan a support request")).toBeNull();
 expect(screen.getByText("Invite a supporter").getAttribute("href")).toBe("/invitations");
 fireEvent.click(screen.getByText("Refresh network"));
 await screen.findByRole("alert");
 expect(screen.queryByText("Invite a supporter")).toBeNull();
 expect(screen.queryByText(/Demo data/)).toBeNull();
});

it("requires the support approval even when opportunity guidance is configured",async()=>{
 setup("scholar-athlete");
 vi.stubEnv("VERCEL_ENV","production");
 vi.stubEnv("PBOS_API_URL","https://pbos-core-73684447076.us-west1.run.app/pbos/v1");
 vi.stubEnv("PBOS_GOOGLE_PROVIDER","//iam.googleapis.com/projects/73684447076/locations/global/workloadIdentityPools/test/providers/test");
 for(const key of ["PBOS_CONNECTOR_SECRET_BASE64","PBOS_ORGANIZATION_ID","PBOS_CONNECTOR_ID","PBOS_CONNECTOR_KEY_ID","PBOS_OPPORTUNITY_JOURNEY_APPROVAL_ID"]){
   vi.stubEnv(key,"fixture");
 }
 vi.stubEnv("PBOS_SUPPORT_REQUEST_APPROVAL_ID","");
 expect((await (await get()).json()).requestsAvailable).toBe(false);
 vi.stubEnv("PBOS_SUPPORT_REQUEST_APPROVAL_ID","fixture-support");
 expect(await (await get()).json()).toEqual({version:1,active:1,pending:1,helpers:1,requestsAvailable:true});
});
