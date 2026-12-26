// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST, PATCH } from "@/app/api/groups/messages/route";

const auth = vi.hoisted(()=>vi.fn());
const publish = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
vi.mock("@/pbos/connector/identity-mapper",()=>({
  PlaybookIdentityMapper:class { mapSupabaseIdentity(){return {mappingId:"mapping",pbosIdentity:{provenance:"local"}};} },
}));
vi.mock("@/pbos/connector/signed-server-transport",()=>({SignedPlaybookPbosTransport:class {}}));
vi.mock("@/pbos/connector/pbos-runtime-client",()=>({PlaybookPbosRuntimeClient:class {send=publish;}}));
beforeEach(()=>{
  for (const key of ["API_URL","ORGANIZATION_ID","CONNECTOR_ID","CONNECTOR_KEY_ID","CONNECTOR_SECRET_BASE64"])
    vi.stubEnv("PBOS_"+key,"synthetic-only");
  publish.mockReset().mockResolvedValue({success:true,provenance:[]});
});
afterEach(()=>vi.unstubAllEnvs());
const message = {id:"m",conversation_id:"c",sender_id:"actor",body:"hello world",delivery_state:"DELIVERED",moderation_state:"VISIBLE"};
const input = {action:"SEND",conversationId:"c",requestId:"r",body:" hello   world "};
function request(body:object,method="POST"){
  return new NextRequest("https://example.invalid/api/groups/messages",{method,body:JSON.stringify(body)});
}
function setup(opts:{fresh?:boolean;row?:object;receipt?:unknown;files?:string[];deadline?:unknown;hidden?:boolean;denied?:boolean}={}){
  const row = {...message,...opts.row};
  const bind = vi.fn();
  const stage = vi.fn();
  const rpc = vi.fn(async(name:string)=>{
    if (name==="get_supervised_group_inbox_deadline") return {data:opts.deadline===undefined ? null : opts.deadline};
    if (name==="finalize_governed_message_delivery") return {data:opts.receipt??row};
    return {error:{message:"private detail"}};
  });
  let reads=0;
  const from = vi.fn((table:string)=>{
    let insert=false;
    const chain = {
      select:()=>chain,eq:()=>chain,not:()=>chain,
      upsert:()=>{stage();insert=true;return chain;},
      update:()=>{bind();return chain;},
      order:()=>({data:table==="pbos_messages" ? (opts.hidden ? [] : [row]) :
        (opts.files??[]).map(id=>({id,message_id:"m",conversation_id:"c"}))}),
      maybeSingle:()=>{
        if (table==="pbos_conversations") return {data:opts.denied && ++reads>1 ? null :
          {id:"c",group_id:"g",conversation_kind:"group",status:"ACTIVE"}};
        if (table==="groups") return {data:{id:"g",name:"Garden"}};
        if (table==="pbos_conversation_participants") return {data:{user_id:"actor",conversation_id:"c"}};
        if (table==="pbos_messages") return {data:insert ? (opts.fresh ? {...row,delivery_state:"PENDING"} : null) : row};
        throw new Error("unexpected query");
      },
    };
    return chain;
  });
  auth.mockResolvedValue({user:{id:"actor"},supabase:{from,rpc}});
  return {bind,stage,from,finalized:()=>rpc.mock.calls.some(([name])=>name==="finalize_governed_message_delivery")};
}
async function denied(response:Response,status:number){
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.text()).not.toMatch(/hello world|private detail|Garden|PBOS_/);
}
it.each([{conversation_id:"other"},{sender_id:"other"},{body:"different"},{delivery_state:"PENDING"},
  {delivery_state:"FAILED"},{moderation_state:"HIDDEN"}])("rejects conflicting or incomplete replay %# before publishing",async row=>{
  const db=setup({row});
  await denied(await POST(request(input)),409);
  expect(publish).not.toHaveBeenCalled();
  expect(db.finalized()).toBe(false);
});
it.each([[["a"],["b"]],[[],["b"]],[["a"],[]]])("never rebinds files on a changed replay %#",async(files,attachmentIds)=>{
  const db=setup({files});
  await denied(await POST(request({...input,attachmentIds})),409);
  expect(db.bind).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});
it("acknowledges only an exact delivered replay with the same set of attachments",async()=>{
  const db=setup({files:["a","b"]});
  const result=await POST(request({...input,attachmentIds:["b","a"]}));
  expect(result.status).toBe(200);
  expect((await result.json()).conversation.id).toBe("c");
  expect(db.bind).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  expect(db.finalized()).toBe(false);
});
it("does not acknowledge a replay after the message is no longer visible",async()=>{
  setup({hidden:true});
  await denied(await POST(request(input)),409);
  expect(publish).not.toHaveBeenCalled();
});
it("rechecks access before returning a previously delivered conversation",async()=>{
  setup({denied:true});
  await denied(await POST(request(input)),403);
  expect(publish).not.toHaveBeenCalled();
});
it.each([{attachmentIds:"a"},{attachmentIds:[null]},{attachmentIds:["a","a"]},
  {attachmentIds:["a","b","c","d","e","f"]},{body:{}},{requestId:true},{body:"  "}])("rejects invalid send data %# before staging",async invalid=>{
  const db=setup({fresh:true});
  await denied(await POST(request({...input,...invalid})),400);
  expect(db.stage).not.toHaveBeenCalled();
});
it("allows an unexpired group send through the governed transport",async()=>{
  const db=setup({fresh:true,deadline:new Date(Date.now()+60000).toISOString()});
  const result=await POST(request(input));
  expect(result.status).toBe(201);
  expect(publish).toHaveBeenCalledOnce();
  expect(db.finalized()).toBe(true);
});
it.each(["",false,"-infinity","2000-01-01T00:00:00Z"])("fails closed on invalid or expired deadlines %#",async deadline=>{
  const db=setup({fresh:true,deadline});
  await denied(await POST(request(input)),403);
  expect(db.stage).not.toHaveBeenCalled();
});
it("redacts database and connector errors for open, report and send",async()=>{
  setup({fresh:true});
  await denied(await POST(request({action:"OPEN",groupId:"g"})),403);
  await denied(await PATCH(request({action:"REPORT",conversationId:"c",messageId:"m"},"PATCH")),503);
  publish.mockRejectedValueOnce(new Error("private detail"));
  await denied(await POST(request(input)),503);
});

it.each([true,{...message,id:"another"},{...message,sender_id:"other"},
  {...message,conversation_id:"other"},{...message,delivery_state:"PENDING"},
  {...message,body:"unrelated"}])("requires delivery confirmation for the same message %#",async receipt=>{
  setup({fresh:true,receipt});
  await denied(await POST(request(input)),503);
  expect(publish).toHaveBeenCalledOnce();
});
it("never publishes a mismatched staging result",async()=>{
  setup({fresh:true,row:{sender_id:"other"}});
  await denied(await POST(request(input)),503);
  expect(publish).not.toHaveBeenCalled();
});
it("withholds history when access ends between delivery and refresh",async()=>{
  setup({fresh:true,denied:true});
  await denied(await POST(request(input)),403);
  expect(publish).toHaveBeenCalledOnce();
});
