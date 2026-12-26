// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET, POST, DELETE } from "@/app/api/support-network/messages/attachments/route";

const auth=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:auth}));
const sent = {id:"doc",conversation_id:"room",message_id:"message",uploader_id:"peer",
  storage_path:"room/peer/file",original_name:"work.pdf",mime_type:"application/pdf",byte_size:3};
const staged = {...sent,uploader_id:"viewer",message_id:null,storage_path:"room/viewer/file"};
const link = "https://storage.invalid/private";
const headers={"X-Playbook-Viewer":"viewer","X-Playbook-Conversation":"room","X-Playbook-Message":"message"};
function request(method="GET",overrides={},room="room"){
  const form = new FormData();
  form.set("conversationId",room);
  form.set("file",new File(["abc"],"work.pdf",{type:"application/pdf"}));
  return new NextRequest("https://example.invalid/files?attachmentId=doc",{
    method,headers:{...headers,...overrides},body:method==="POST"?form:undefined,
  });
}
function setup(first:unknown=sent,second:unknown=first){
  const sign=vi.fn().mockResolvedValue({data:{signedUrl:link}});
  const remove=vi.fn().mockResolvedValue({data:[{}]});
  const upload=vi.fn().mockResolvedValue({data:{}});
  const storage={from:vi.fn(()=>({createSignedUrl:sign,remove,upload}))};
  const read=vi.fn().mockResolvedValueOnce({data:first}).mockResolvedValue({data:second});
  const query={eq:()=>query,select:()=>query,is:()=>query,maybeSingle:read,
    insert:()=>query,single:vi.fn().mockResolvedValue({data:staged}),delete:vi.fn(()=>query)};
  const from=vi.fn((table:string)=>table==="pbos_conversations"?
    {...query,select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:{id:"room"}})})})})}:query);
  auth.mockResolvedValue({user:{id:"viewer"},supabase:{from,storage}});
  return {sign,remove,upload,read,query,from};
}
async function failure(response:Response,status:number){
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.text()).not.toMatch(/work.pdf|storage.invalid|private detail|storage_path/);
}
it.each([GET,POST,DELETE])("rejects stale sessions before a database or storage call %#",async handler=>{
  const db=setup();
  await failure(await handler(request(handler.name,{"X-Playbook-Viewer":"other"})),403);
  expect(db.from).not.toHaveBeenCalled();
});
it.each([GET,POST,DELETE])("keeps anonymous denials private %#",async handler=>{
  auth.mockResolvedValue({user:null});
  await failure(await handler(request(handler.name)),401);
});
it.each([{id:"other"},{conversation_id:"another"},{message_id:"different"},{message_id:null},
  {storage_path:"another/peer/file"},{storage_path:"room/another/file"}])("refuses unrelated metadata before signing %#",async delta=>{
  const db=setup({...sent,...delta});
  await failure(await GET(request()),404);
  expect(db.sign).not.toHaveBeenCalled();
});
it.each([null,{...sent,storage_path:"room/peer/other"},{...sent,message_id:"different"}])("discards signed result on access or identity change %#",async row=>{
  const db=setup(sent,row);
  await failure(await GET(request()),404);
  expect(db.sign).toHaveBeenCalledOnce();
});
it("returns a short-lived link only after two authorized matching reads",async()=>{
  const db=setup();
  const response=await GET(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const result=await response.json();
  expect(result).toMatchObject({signedUrl:link,expiresIn:60,attachment:{id:"doc",conversation_id:"room",message_id:"message"}});
  expect(result.attachment.storage_path).toBeUndefined();
  expect(db.sign).toHaveBeenCalledWith(sent.storage_path,60);
  expect(db.read).toHaveBeenCalledTimes(2);
});
it("redacts storage failure details",async()=>{
  const db=setup();
  db.sign.mockRejectedValueOnce(new Error("private detail"));
  await failure(await GET(request()),503);
});
it("rejects upload to another conversation before staging",async()=>{
  const db=setup();
  await failure(await POST(request("POST",{},"other")),403);
  expect(db.upload).not.toHaveBeenCalled();
});
it("returns only private staged file metadata to the uploader",async()=>{
  const db=setup();
  const response=await POST(request("POST"));
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const {attachment}=await response.json();
  expect(attachment).toMatchObject({id:"doc",conversation_id:"room",message_id:null});
  expect(attachment.storage_path).toBeUndefined();
  expect(db.upload).toHaveBeenCalledOnce();
});
it("does not acknowledge metadata after a failed upload",async()=>{
  const db=setup();
  db.upload.mockResolvedValueOnce({error:{message:"private detail"}});
  await failure(await POST(request("POST")),503);
  expect(db.query.single).not.toHaveBeenCalled();
});
it("keeps sent files immutable",async()=>{
  const db=setup({...staged,message_id:"m"});
  await failure(await DELETE(request("DELETE")),409);
  expect(db.remove).not.toHaveBeenCalled();
});
it.each([{uploader_id:"other"},{conversation_id:"other"},{storage_path:"other/viewer/file"}])("rejects removal outside this draft %#",async delta=>{
  const db=setup({...staged,...delta});
  await failure(await DELETE(request("DELETE")),404);
  expect(db.remove).not.toHaveBeenCalled();
});
it("does not claim removal if scoped delete matches nothing",async()=>{
  setup(staged,null);
  await failure(await DELETE(request("DELETE")),409);
});
it("confirms removal of one matching staged file",async()=>{
  const db=setup(staged,{id:"doc"});
  const response=await DELETE(request("DELETE"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ok:true,attachmentId:"doc",conversationId:"room"});
  expect(db.remove).toHaveBeenCalledWith([staged.storage_path]);
});
