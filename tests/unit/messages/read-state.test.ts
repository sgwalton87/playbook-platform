// @vitest-environment node
import { NextRequest } from "next/server";
import { expect,it,vi } from "vitest";
import { GET,POST } from "@/app/api/messages/read-receipts/route";
const auth=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
const conversationId="11111111-1111-4111-8111-111111111111";
const message="22222222-2222-4222-8222-222222222222";
const row={message_id:message,read_count:"2",private_field:"private detail"};
const time="2026-12-20T14:00:00.000Z";
function setup(data:unknown=[row],mark:unknown=time){
  const rpc=vi.fn().mockImplementation(async name=>name==="mark_governed_conversation_read"?{data:mark}:{data});
  auth.mockResolvedValue({user:{id:"actor"},supabase:{rpc}});
  return rpc;
}
const read=(actor="actor")=>GET(new NextRequest("https://example.invalid/?conversationId="+conversationId,{headers:{"X-Playbook-Viewer":actor}}));
const write=(actor="actor",id:unknown=conversationId)=>POST(new NextRequest("https://example.invalid/",{
  method:"POST",headers:{"X-Playbook-Viewer":actor},body:JSON.stringify({conversationId:id}),
}));
async function denied(r:Response,status:number){
  expect(r.status).toBe(status);
  expect(r.headers.get("cache-control")).toBe("private, no-store");
  expect(await r.text()).not.toMatch(/private detail|22222222/);
}
it("reads only aggregate counts without marking the thread",async()=>{
  const rpc=setup();
  const result=await read();
  expect(await result.json()).toEqual({currentUserId:"actor",conversationId,receipts:{[message]:2}});
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(rpc.mock.calls).toEqual([["get_governed_message_read_receipts",{p_conversation_id:conversationId}]]);
});
it("returns the database timestamp and fresh counts for an explicit mark",async()=>{
  const rpc=setup();
  const result=await write();
  expect(await result.json()).toEqual({currentUserId:"actor",conversationId,receipts:{[message]:2},readAt:time});
  expect(rpc.mock.calls.map(x=>x[0])).toEqual(["mark_governed_conversation_read","get_governed_message_read_receipts"]);
});
it.each([read,write])("denies a stale viewer before any receipt action %#",async call=>{
  const rpc=setup();
  await denied(await call("other"),403);
  expect(rpc).not.toHaveBeenCalled();
});
it.each([read,write])("redacts permission failures %#",async call=>{
  setup().mockResolvedValueOnce({error:{message:"private detail",code:"42501"}});
  await denied(await call(),403);
});
it.each([null,{},true,["room"],"invalid"])("never coerces invalid mark targets %#",async id=>{
  const rpc=setup();
  await denied(await write("actor",id),400);
  expect(rpc).not.toHaveBeenCalled();
});
it.each([null,"",true,"yesterday"])("does not confirm an invalid database timestamp %#",async mark=>{
  setup([],mark);
  await denied(await write(),503);
});
it.each([null,[row,row],[{...row,message_id:""}],...[null,true,"-1",1.5,"9007199254740992","1e1",""].map(read_count=>[{...row,read_count}])].map(data=>({data})))("withholds a malformed count set %#",async ({data})=>{
  setup(data);
  await denied(await read(),503);
});
it("does not repeat the write if access ends during confirmation",async()=>{
  const rpc=setup().mockResolvedValueOnce({data:time}).mockResolvedValueOnce({error:{code:"42501",message:"private detail"}});
  await denied(await write(),403);
  expect(rpc).toHaveBeenCalledTimes(2);
});
