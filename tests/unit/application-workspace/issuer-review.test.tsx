import React from "react";
import {afterEach,expect,it,vi} from "vitest";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import Page from "@/app/record/issuer/page";
import {GET,POST} from "@/app/api/record/issuer/route";
const session=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:session}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth:{
  onAuthStateChange(callback:(event:string,session:{user:{id:string}})=>void){
    callback("INITIAL_SESSION",{user:{id:"issuer"}});
    return {data:{subscription:{unsubscribe:vi.fn()}}};
  },
}}}));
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
  rpc.mockResolvedValueOnce({data:[{scope_id:id,issued:false}]})
    .mockResolvedValueOnce({data:crypto.randomUUID()});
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

it.each([true,false])("requires a claim ID for both issuer operations, approve=%s",async approve=>{
  const rpc=vi.fn();
  session.mockResolvedValue({user:{id:"issuer"},supabase:{rpc}});
  async function submit(value:unknown){
    rpc.mockResolvedValueOnce({data:[{scope_id:id,issued:!approve}]})
      .mockResolvedValueOnce({data:value});
    return POST(new Request(endpoint,{method:"POST",
      headers:{"x-record-owner":"issuer","Content-Type":"application/json"},
      body:JSON.stringify({confirm:true,id,approve})}));
  }
  for (const invalid of [null,[],[{scope_id:id}],true,"missing",{recorded:true}]){
    const response=await submit(invalid);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({});
  }
  const response=await submit(crypto.randomUUID());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({recorded:true});
});

const pendingQueue={owner:"issuer",items:[{id,title:"Exhibit",achievement:"Art",issued:false,expiresAt:"2099-01-01"}]};
it("rejects a text acknowledgment without resending the decision",async()=>{
  const read=vi.fn().mockResolvedValueOnce(Response.json(pendingQueue))
    .mockResolvedValueOnce(Response.json({recorded:"false"}))
    .mockResolvedValueOnce(Response.json(pendingQueue));
  vi.stubGlobal("fetch",read);
  render(<Page/>);
  fireEvent.click(await screen.findByText("Review evidence"));
  fireEvent.click(screen.getByText("Confirm verification"));
  await screen.findByText(/Decision could not be confirmed/);
  await screen.findByText("Review evidence");
  expect(screen.queryByText("Verification recorded.")).toBeNull();
  expect(read.mock.calls.filter(([,init])=>init.method==="POST")).toHaveLength(1);
});

it("does not show a superseded decision receipt after refocus",async()=>{
  let release!: (response:Response)=>void;
  const pending=new Promise<Response>(resolve=>{release=resolve;});
  const read=vi.fn().mockImplementation(async (_path,init)=>{
    if(init.method==="POST")return pending;
    return Response.json({owner:"issuer",items:[]});
  }).mockResolvedValueOnce(Response.json(pendingQueue));
  vi.stubGlobal("fetch",read);
  render(<Page/>);
  fireEvent.click(await screen.findByText("Review evidence"));
  fireEvent.click(screen.getByText("Confirm verification"));
  fireEvent.focus(window);
  await screen.findByText("No current assignments.");
  await act(async()=>{release(Response.json({recorded:true}));await pending;});
  expect(screen.queryByText("Verification recorded.")).toBeNull();
  expect(read.mock.calls.filter(([,init])=>init.method==="POST")).toHaveLength(1);
});
