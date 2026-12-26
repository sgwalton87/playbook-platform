import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import InboxV2 from "@/components/messages/InboxV2";
import { VerifiedViewerContext } from "@/components/auth/verified-viewer";

const subscription = vi.hoisted(() => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
  return channel;
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { channel: () => subscription, removeChannel: vi.fn() },
}));
vi.mock("@/components/ui", () => ({
  PlaybookHero: () => null,
  PlaybookPage: ({ children }: React.PropsWithChildren) => <main>{children}</main>,
  PlaybookPill: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  subscription.on.mockClear();
  subscription.subscribe.mockClear();
});

const file={id:"doc",conversation_id:"room",message_id:"msg",original_name:"private.pdf",mime_type:"application/pdf",byte_size:3};
const staged={...file,message_id:null,original_name:"draft.pdf"};
const first={id:"room",relationship:{relationship:"Advisor"},unreadCount:0,
  messages:[{id:"msg",sender_id:"peer",body:"See the file",created_at:"2026-12-12",attachments:[file]}]};
const second={...first,id:"room2",relationship:{relationship:"Mentor"},messages:[]};
const link="https://example.invalid/signed";
const renderViewer=(id="viewer")=><VerifiedViewerContext.Provider value={id}><InboxV2/></VerifiedViewerContext.Provider>;

async function setup(){
  const open=vi.fn();
  vi.stubGlobal("open",open);
  const files=vi.fn();
  const send=vi.fn();
  vi.stubGlobal("fetch",vi.fn(async (path:string,init:RequestInit={})=>{
    if(path.startsWith("/api/support-network/messages/attachments")) return files(init);
    if(path==="/api/support-network/messages") return init.method==="POST" ? send() : Response.json({conversations:[first,second]});
    if(path==="/api/groups/messages") return Response.json({conversations:[{...first,group:{name:"Cohort",id:"g"},id:"shared"}]});
    return Response.json({conversations:[],choices:[],viewerId:"viewer"});
  }));
  const view=render(renderViewer());
  await screen.findByText("See the file");
  const select=(name:RegExp)=>fireEvent.click(screen.getByRole("button",{name}));
  function upload(){
    fireEvent.change(screen.getByLabelText("Add private attachment"),{target:{files:[new File(["abc"],"draft.pdf",{type:"application/pdf"})]}});
  }
  return {files,send,open,view,select,upload};
}

it("clears the old draft when the recipient changes",async()=>{
  const {select}=await setup();
  fireEvent.change(screen.getByLabelText("Message"),{target:{value:"private note"}});
  select(/Mentor/);
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("");
});
it("cannot stage a late upload after switching away and back",async()=>{
  const {files,select,upload}=await setup();
  const delayed=Promise.withResolvers<Response>();
  files.mockReturnValueOnce(delayed.promise);
  upload();
  select(/Mentor/);
  select(/Advisor/);
  await act(async()=>delayed.resolve(Response.json({attachment:staged})));
  expect(screen.queryByText(/draft.pdf/)).toBeNull();
});
it.each(["change","account","invalidate"])("does not open a stale private download after %s",async mode=>{
  const {files,open,view,select}=await setup();
  const delayed=Promise.withResolvers<Response>();
  files.mockReturnValueOnce(delayed.promise);
  if(mode==="invalidate"){
    await act(async()=>{
      subscription.subscribe.mock.calls[0][0]("SUBSCRIBED");
      subscription.on.mock.calls[2][2]({extension:"postgres_changes",status:"ok"});
    });
    select(/Cohort/);
  }
  select(/private.pdf/);
  if(mode==="change") select(/Mentor/);
  if(mode==="account") view.rerender(renderViewer("other"));
  if(mode==="invalidate") await act(async()=>subscription.on.mock.calls[1][2]());
  await act(async()=>delayed.resolve(Response.json({signedUrl:link,attachment:{...file,conversation_id:mode==="invalidate"?"shared":"room"}})));
  expect(open).not.toHaveBeenCalled();
});
it("binds the authorized download to this viewer, conversation and message",async()=>{
  const {files,open,select}=await setup();
  files.mockResolvedValueOnce(Response.json({signedUrl:link,attachment:file}));
  select(/private.pdf/);
  await waitFor(()=>expect(open).toHaveBeenCalledWith(link,"_blank","noopener,noreferrer"));
  const headers=new Headers(files.mock.calls[0][0].headers);
  expect(headers.get("X-Playbook-Viewer")).toBe("viewer");
  expect(headers.get("X-Playbook-Conversation")).toBe("room");
  expect(headers.get("X-Playbook-Message")).toBe("msg");
});
it.each([{id:"other"},{conversation_id:"other"},{message_id:"other"}])("rejects a mismatched download receipt %#",async delta=>{
  const {files,open,select}=await setup();
  files.mockResolvedValueOnce(Response.json({signedUrl:link,attachment:{...file,...delta}}));
  await act(async()=>{select(/private.pdf/);});
  expect(open).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toMatch(/attachment/i);
});
it("keeps a staged file on an uncertain removal and only clears a confirmed one",async()=>{
  const {files,select,upload}=await setup();
  files.mockResolvedValueOnce(Response.json({attachment:staged}))
    .mockResolvedValueOnce(Response.json({ok:true,attachmentId:"other",conversationId:"room"}))
    .mockResolvedValueOnce(Response.json({ok:true,attachmentId:"doc",conversationId:"room"}));
  upload();
  await screen.findByRole("button",{name:"Remove"});
  await act(async()=>{select(/Remove/);});
  expect(screen.getByRole("alert").textContent).toMatch(/remov/i);
  expect((screen.getByRole("button",{name:"Send message"}) as HTMLButtonElement).disabled).toBe(true);
  await act(async()=>{select(/Remove/);});
  expect((screen.getByRole("button",{name:"Send message"}) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.queryByRole("button",{name:"Remove"})).toBeNull();
  for(const [init] of files.mock.calls) expect(new Headers(init.headers).get("X-Playbook-Conversation")).toBe("room");
});
it("does not accept a file staged for another conversation",async()=>{
  const {files,upload}=await setup();
  files.mockResolvedValueOnce(Response.json({attachment:{...staged,conversation_id:"room2"}}));
  await act(async()=>{upload();});
  expect(screen.queryByText(/draft.pdf/)).toBeNull();
});
it("does not erase a new recipient's draft after a late send",async()=>{
  const {select,send}=await setup();
  const delayed=Promise.withResolvers<Response>();
  send.mockReturnValueOnce(delayed.promise);
  fireEvent.change(screen.getByLabelText("Message"),{target:{value:"first"}});
  select(/Send message/);
  expect(send).toHaveBeenCalledOnce();
  select(/Mentor/);
  const box=screen.getByLabelText("Message") as HTMLTextAreaElement;
  expect(box.disabled).toBe(false);
  fireEvent.change(box,{target:{value:"second"}});
  await act(async()=>delayed.resolve(Response.json({conversation:first})));
  expect(box.value).toBe("second");
});

it("does not open a non-web link",async()=>{
  const {files,open,select}=await setup();
  files.mockResolvedValueOnce(Response.json({signedUrl:"data:text/plain,synthetic",attachment:file}));
  await act(async()=>{select(/private.pdf/);});
  expect(open).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toMatch(/attachment/i);
});
it("rejects a transport error without displaying storage details",async()=>{
  const {files,select}=await setup();
  files.mockRejectedValueOnce(new Error("private storage detail"));
  await act(async()=>{select(/private.pdf/);});
  expect(screen.getByRole("alert").textContent).not.toMatch(/private storage detail/);
});

it("can exclude an unconfirmed file without another storage request",async()=>{
  const {files,select,upload}=await setup();
  files.mockResolvedValueOnce(Response.json({attachment:staged})).mockRejectedValueOnce(new Error());
  upload();
  await screen.findByRole("button",{name:"Remove"});
  await act(async()=>{select(/Remove/);});
  select(/Leave out of message/);
  expect(screen.getByText(/Storage removal is unconfirmed/)).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Remove"})).toBeNull();
  expect(files).toHaveBeenCalledTimes(2);
  expect((screen.getByRole("button",{name:"Send message"}) as HTMLButtonElement).disabled).toBe(false);
});
