import React from "react";
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import Page from "@/app/record/issuer/page";
import {GET,POST} from "@/app/api/record/issuer/route";
const session=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:session}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const id=crypto.randomUUID();
const endpoint="https://example.org/api/record/issuer";
it("returns only assigned fields and refuses a changed account, forged input and stale scope",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:[{scope_id:id,achievement_title:"Art",evidence_title:"Exhibit",issued:false,url:"private"}]});
  session.mockResolvedValue({user:{id:"issuer"},supabase:{rpc}});
  const send=(owner:string,extra:object={})=>POST(new Request(endpoint,{method:"POST",
    headers:{"x-record-owner":owner,"Content-Type":"application/json"},body:JSON.stringify({confirm:true,id,approve:true,...extra})}));
  const result=await GET(new Request(endpoint));
  expect(result.headers.get("Cache-Control")).toContain("no-store");
  expect(await result.text()).not.toContain("private");
  expect((await send("other")).status).toBe(403);
  expect((await send("issuer",{confirm:false})).status).toBe(400);
  expect((await send("issuer",{owner:"other"})).status).toBe(400);
  expect((await send("issuer",{id:crypto.randomUUID()})).status).toBe(409);
  expect(rpc).not.toHaveBeenCalledWith("decide_record_evidence",expect.anything());
  expect((await send("issuer")).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("decide_record_evidence",{scope_id:id,approve:true});
});
it.each([true,false])("confirms changes before sending a decision, issued=%s",async issued=>{
  const queue={owner:"issuer",items:[{id,title:"Exhibit",achievement:"Art",issued,expiresAt:"2099-01-01"}]};
  const read=vi.fn().mockResolvedValueOnce(Response.json(queue)).mockResolvedValueOnce(Response.json({recorded:true}))
    .mockResolvedValueOnce(Response.json({owner:"issuer",items:[]}));
  vi.stubGlobal("fetch",read);
  render(<Page/>);
  const open=()=>screen.findByText(issued?"Withdraw verification":"Review evidence");
  fireEvent.click(await open());
  fireEvent.click(screen.getByText("Cancel"));
  expect(read).toHaveBeenCalledTimes(1);
  fireEvent.click(await open());
  fireEvent.click(screen.getByText(issued?"Confirm withdrawal":"Confirm verification"));
  await screen.findByText("No current assignments.");
  expect(JSON.parse(read.mock.calls[1][1].body)).toEqual({id,confirm:true,approve:!issued});
});
