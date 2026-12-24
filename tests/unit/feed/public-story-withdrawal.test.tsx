import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PublicStoryPage from "@/app/story/[id]/page";

const fake=vi.hoisted(()=>({read:vi.fn(),permission:vi.fn(),subscribe:vi.fn(),unsub:vi.fn()}));
vi.mock("next/navigation",()=>({usePathname:()=>"/story/fictional",useParams:()=>({id:"00000000-0000-4000-8000-000000000001"})}));
vi.mock("@/components/feed/ReportStoryControl",()=>({ReportStoryControl:()=>null}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{onAuthStateChange:fake.subscribe},
  from:()=>({select(){return this;},eq(){return this;},maybeSingle:fake.read}),
  rpc:(name:string,args:unknown)=> name==="is_public_feed_story" ? fake.permission(args) : Promise.resolve({data:[]}),
}}));
const id="00000000-0000-4000-8000-000000000001";
const post={id,user_id:"owner",body:"Synthetic story",created_at:"2026-12-23",visibility:"public",
  moderation_state:"visible",media_type:"video",media_url:"/api/social/media/"+id};
beforeEach(()=>{
  vi.useFakeTimers();
  fake.read.mockResolvedValue({data:post});
  fake.permission.mockResolvedValue({data:true});
  fake.subscribe.mockReturnValue({data:{subscription:{unsubscribe:fake.unsub}}});
});
afterEach(()=>{cleanup();vi.useRealTimers();vi.resetAllMocks();});
async function open() { await act(async()=>{render(<PublicStoryPage/>);}); }
async function tick(ms:number) { await act(async()=>{await vi.advanceTimersByTimeAsync(ms);}); }

it("removes an open story and video when permission changes, without refreshing the tab",async()=>{
  await open();
  expect(screen.getByText(post.body)).toBeTruthy();
  expect(screen.getByRole("link",{name:/Public News Feed/}).getAttribute("href")).toBe("/news");
  expect(screen.getByLabelText("Published Playbook story video")).toBeTruthy();
  expect(fake.permission).toHaveBeenCalledWith({story_id:id,expected_author:"owner"});
  fake.permission.mockResolvedValue({data:false});
  await tick(25000);
  expect(screen.queryByText(post.body)).toBeNull();
  expect(screen.queryByLabelText("Published Playbook story video")).toBeNull();
  expect(screen.getByText("This story is not public")).toBeTruthy();
  await tick(60000);
  expect(fake.permission).toHaveBeenCalledTimes(2);
});
it("expires an unanswered check and ignores late approval",async()=>{
  await open();
  const pending=Promise.withResolvers<{data:boolean}>();
  fake.permission.mockReturnValueOnce(pending.promise);
  await tick(30000);
  expect(screen.getByText("Story temporarily unavailable")).toBeTruthy();
  await act(async()=>pending.resolve({data:true}));
  expect(screen.queryByText(post.body)).toBeNull();
});
it("clears before history restore and ignores a stale first load",async()=>{
  const pending=Promise.withResolvers<{data:typeof post}>();
  fake.read.mockReturnValueOnce(pending.promise).mockResolvedValue({data:null});
  await open();
  fireEvent(window,new PageTransitionEvent("pagehide",{persisted:true}));
  await act(async()=>{fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}));});
  await act(async()=>pending.resolve({data:post}));
  expect(screen.getByText("This story is not public")).toBeTruthy();
  expect(fake.permission).not.toHaveBeenCalled();
});
it("rechecks a changed account and never embeds a legacy direct URL",async()=>{
  fake.read.mockResolvedValue({data:{...post,media_url:"https://example.invalid/legacy"}});
  await open();
  expect(screen.getByText(post.body)).toBeTruthy();
  expect(screen.queryByLabelText("Published Playbook story video")).toBeNull();
  const notify=fake.subscribe.mock.calls[0][0];
  fake.permission.mockResolvedValue({data:false});
  await act(async()=>{notify("INITIAL_SESSION",{user:{id:"a"}});notify("SIGNED_IN",{user:{id:"b"}});});
  expect(screen.queryByText(post.body)).toBeNull();
  expect(screen.getByText("This story is not public")).toBeTruthy();
});
it("never displays an owner history row on ambiguous permission",async()=>{
  fake.permission.mockResolvedValue({data:"true"});
  await open();
  expect(screen.queryByText(post.body)).toBeNull();
  expect(screen.getByText("Story temporarily unavailable")).toBeTruthy();
});
