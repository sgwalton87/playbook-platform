// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import * as inbox from "@/app/api/support-network/messages/route";
import * as support from "@/app/api/pbos/application-support/route";

const auth=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));

it("rechecks permission and end date for both lists and both submissions before any delivery",async()=>{
  const lookups:string[][]=[];
  const from=(table:string)=>{
    const filters:string[]=[];
    if(table==="support_relationships")lookups.push(filters);
    else if(table!=="application_workspaces")throw Error("Unexpected write or delivery");
    const query={
      select:()=>query, order:()=>query,
      or:(clause:string)=>{filters.push(clause);return query;},
      eq:(k:string,v:string)=>{filters.push(k+"="+v);return query;},
      is:(k:string,v:null)=>{filters.push(k+"="+v);return query;},
      contains:(k:string,v:string[])=>{filters.push(k+"="+v.join(","));return query;},
      maybeSingle:async()=>({data:table==="application_workspaces"?{id:"work",scholar_id:"me"}:null}),
      then:(resolve:(r:unknown)=>void)=>resolve({data:[]})
    };
    return query;
  };
  auth.mockResolvedValue({user:{id:"me",email:"me@example.org"},supabase:{from}});
  const post=()=>new NextRequest("https://example.org",{method:"POST",
    body:JSON.stringify({workspaceId:"work",requestId:"req",relationshipId:"rel",category:"OTHER",body:"test"})});
  expect(await (await inbox.GET()).json()).toEqual({conversations:[]});
  expect(await (await support.GET()).json()).toMatchObject({relationships:[]});
  expect((await inbox.POST(post())).status).toBe(404);
  expect((await support.POST(post())).status).toBe(403);
  expect(lookups).toHaveLength(6);
  for(const lookup of lookups)expect(lookup).toEqual(expect.arrayContaining(["status=active","ended_at=null"]));
  for(const row of lookups.slice(0,3)) expect(row).toContain('permissions.cs.["support_tasks"],permissions.cs.["messaging"]');
  for(const row of lookups.slice(3)) expect(row).toContain("permissions=support_tasks");
  expect(lookups.find(row=>row.includes("supporter_email=me@example.org"))).toContain("supporter_id=null");
});
