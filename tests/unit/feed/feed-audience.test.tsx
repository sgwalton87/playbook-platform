import { POST } from "@/app/api/trust/report/route";
import { NextRequest } from "next/server";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PublicFeed from "@/components/public/PublicNewsFeed";
import Feed from "@/app/feed/page";
import { readableStories } from "@/lib/feed/audience";

const fake = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), router: { replace: vi.fn() },
  auth: { getUser: vi.fn(), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  storage: { from: () => ({ list: async () => ({ data: [] }) }) },
}));
vi.mock("@/lib/supabaseClient", () => ({ supabase: fake }));
vi.mock("next/navigation", () => ({ usePathname: () => "/feed", useRouter: () => fake.router }));
vi.mock("@/components/feed/RecordAccomplishmentStories", () => ({ default: () => null }));
vi.mock("@/lib/supabase/story-upload", () => ({ uploadStoryMedia: vi.fn() }));

const row = (id: string, visibility: string | null, user_id = "other", moderation_state = "visible") =>
  ({ id, visibility, user_id, moderation_state, created_at: "2026-01-01T00:00:00Z", body: id, title: "Example" });
const mixed = [row("Public", "public"), row("Own draft", "private", "owner"),
  row("Other draft", "private"), row("No scope", null), row("Unknown", "school"),
  row("Removed", "public", "owner", "hidden"), row("No moderation", "public", "other", "")];
let activeMode = "scholar";
let publicAllowed: unknown = true;
let more: (() => void) | undefined;
const interactions = vi.fn();
beforeEach(() => {
  activeMode = "scholar";
  publicAllowed = true;
  more = undefined;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: {isIntersecting:boolean}[]) => void) {}
    observe() { more = () => this.callback([{ isIntersecting: true }]); }
    disconnect() { more = undefined; }
  });
  fake.auth.getUser.mockResolvedValue({data:{user:{id:"owner"}}});
  fake.rpc.mockImplementation(async name => ({data:name === "get_feed_page" ? mixed : name === "current_public_feed_ids" ? ["Public"] : name === "can_publish_feed_publicly" ? publicAllowed : []}));
  fake.from.mockImplementation(() => {
    const query = {
      select: () => query, eq: () => query, like: () => query, order: () => query,
      in: (_: string, ids: string[]) => { interactions(ids); return query; },
      single: async () => ({data:{id:"owner", first_name:"Test", role:"scholar", profile_mode:activeMode, onboarding_completed:true, is_active:true}}), limit: async () => ({data:[]}), data: [],
    };
    return query;
  });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

it("distinguishes two owners and denies unknown audience or moderation state", () => {
  expect(readableStories(mixed).map(p=>p.id)).toEqual(["Public"]);
  expect(readableStories(mixed,"owner").map(p=>p.id)).toEqual(["Public","Own draft"]);
  expect(readableStories(mixed,"other").map(p=>p.id)).toEqual(["Public","Other draft"]);
});

it("public news never requests author identities for excluded rows", async () => {
  render(<PublicFeed/>);
  await screen.findByText("Public");
  expect(screen.getAllByTestId("public-news-post")).toHaveLength(1);
  expect(fake.rpc).toHaveBeenLastCalledWith("get_public_member_identities", { requested_ids:["other"] });
  expect(screen.queryByText("Own draft")).toBeNull();
});

it("advances past a page of private posts without using any of them as public cards", async () => {
  fake.rpc.mockResolvedValueOnce({data:Array.from({length:20},(_,i)=>row("draft-"+i,"private","owner"))});
  render(<PublicFeed/>);
  await waitFor(()=>expect(more).toBeDefined());
  expect(screen.queryAllByTestId("public-news-post")).toHaveLength(0);
  expect(fake.rpc).toHaveBeenCalledTimes(1);
  await act(async()=>more?.());
  expect(fake.rpc).toHaveBeenNthCalledWith(2,"get_feed_page",expect.objectContaining({p_cursor_id:"draft-19"}));
  expect(await screen.findByText("Public")).toBeTruthy();
});

it("filters before fetching interactions and shares a revocable link without a text copy",async()=>{
  const share = vi.fn().mockResolvedValue(undefined);
  const send = vi.fn().mockResolvedValue(Response.json({ok:true}));
  vi.stubGlobal("fetch",send);
  const original=Object.getOwnPropertyDescriptor(navigator,"share");
  Object.defineProperty(navigator,"share",{configurable:true,value:share});
  try {
    render(<Feed/>);
    await screen.findByText("Own draft");
    expect(screen.queryByText("Other draft")).toBeNull();
    expect(interactions.mock.calls).toEqual([[["Public","Own draft"]],[["Public","Own draft"]]]);
    fireEvent.click(screen.getByRole("button",{name:"Share"}));
    await screen.findByText("Story shared.");
    expect(share).toHaveBeenCalledWith({title:"Playbook story",url:location.origin+"/story/Public"});
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    if(original) Object.defineProperty(navigator,"share",original);
    else Reflect.deleteProperty(navigator,"share");
  }
});

const session = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:session}));

async function reportForm(options: {hidden?:boolean; user?:string; wrongReceipt?:boolean} = {}) {
  const submitted = vi.fn();
  const receipt = { id: crypto.randomUUID(), target_type:"post", target_id:options.wrongReceipt?"different":"Public" };
  const filters: Record<string,string> = {};
  const query = {
    select: () => query,
    eq: (key:string, value:string) => { filters[key]=value; return query; },
    maybeSingle: async()=>({data:options.hidden?null:{id:"Public"}}),
    insert: (payload:unknown) => { submitted(payload); return query; },
    single: async()=>({data:{...receipt, detail:"private", reporter_id:"owner"}}),
  };
  session.mockResolvedValue({user:{id:options.user ?? "owner"},supabase:{from:()=>query}});
  const replies: {status:number; body:unknown}[]=[];
  const request=vi.fn(async (path:string,init:RequestInit)=>{
    if(path!=="/api/trust/report")throw new Error("unexpected endpoint");
    const response=await POST(new NextRequest("https://example.invalid"+path,{...init,signal:init.signal ?? undefined}));
    replies.push({status:response.status,body:await response.clone().json()});
    return response;
  });
  vi.stubGlobal("fetch",request);
  fake.rpc.mockResolvedValueOnce({data:[...mixed,row("My public story","public","owner")]});
  render(<Feed/>);
  fireEvent.click(await screen.findByRole("button",{name:"Report story"}));
  fireEvent.change(screen.getByLabelText(/Additional detail/),{target:{value:"Example concern"}});
  const send=screen.getByRole("button",{name:"Submit report"});
  return {send,submitted,filters,request,replies,receipt};
}

it("sends one report for someone else's public story and returns no reporter or detail",async()=>{
  const {send,submitted,filters,request,replies,receipt}=await reportForm();
  fireEvent.click(send);
  fireEvent.click(send);
  await screen.findByText("Report submitted to Playbook Trust & Safety.");
  expect(request).toHaveBeenCalledTimes(1);
  expect(filters).toEqual({id:"Public",visibility:"public",moderation_state:"visible"});
  expect(submitted.mock.calls).toEqual([[{reporter_id:"owner",target_type:"post",target_id:"Public",reason:"Safety concern",detail:"Example concern"}]]);
  expect(replies).toEqual([{status:200,body:{ok:true,report:{id:receipt.id,targetId:"Public"}}}]);
});

it("refuses a withdrawn story at submit and clears detail on cancel",async()=>{
  const {send,submitted,replies}=await reportForm({hidden:true});
  fireEvent.click(send);
  await screen.findByText(/no longer available to report/);
  expect(replies[0].status).toBe(404);
  expect(submitted).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(screen.getByText("Report story"));
  expect(screen.getByLabelText(/Additional detail/)).toHaveProperty("value","");
});

it("blocks a server-side account change before inserting",async()=>{
  const {send,submitted,replies}=await reportForm({user:"second"});
  fireEvent.click(send);
  await screen.findByText(/Check your sign-in/);
  expect(replies[0].status).toBe(403);
  expect(submitted).not.toHaveBeenCalled();
});

it("does not confirm or automatically resend a report with a mismatched receipt",async()=>{
  const {send,submitted,replies}=await reportForm({wrongReceipt:true});
  fireEvent.click(send);
  await screen.findByText(/couldn’t confirm your report/);
  expect(replies[0].status).toBe(503);
  expect(screen.queryByText(/Report submitted/)).toBeNull();
  expect(submitted).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText(/Additional detail/)).toHaveProperty("value","Example concern");
});

async function selectGalleryPhoto() {
  render(<Feed />);
  await screen.findByText("Own draft");
  fireEvent.click(screen.getByRole("button", {name:"Gallery"}));
  const input = screen.getByLabelText("Choose a photo");
  const file = new File(["synthetic"], "team.png", {type:"image/png"});
  fireEvent.change(input, {target:{files:[file]}});
  return file;
}

it("keeps a gallery choice local until explicit public confirmation and discards it on cancel", async () => {
  const {uploadStoryMedia} = await import("@/lib/supabase/story-upload");
  await selectGalleryPhoto();
  expect(screen.getByText(/Anyone can see team.png/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
  expect(screen.queryByText("Publish publicly")).toBeNull();
  expect(uploadStoryMedia).not.toHaveBeenCalled();
});

it("rejects a changed account before sending gallery bytes", async () => {
  const {uploadStoryMedia} = await import("@/lib/supabase/story-upload");
  await selectGalleryPhoto();
  fake.auth.getUser.mockResolvedValue({data:{user:{id:"other"}}});
  fireEvent.click(screen.getByRole("button", {name:"Publish publicly"}));
  await screen.findByText(/Your session changed/);
  expect(uploadStoryMedia).not.toHaveBeenCalled();
});

it("uploads the selected file once after confirmation for the same viewer", async () => {
  const {uploadStoryMedia} = await import("@/lib/supabase/story-upload");
  const file = await selectGalleryPhoto();
  const insert = vi.fn().mockResolvedValue({error:null});
  fake.from.mockReturnValueOnce({insert});
  vi.mocked(uploadStoryMedia).mockResolvedValue("https://example.invalid/team.png");
  expect(uploadStoryMedia).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name:"Publish publicly"}));
  await waitFor(() => expect(insert).toHaveBeenCalledWith(expect.objectContaining({user_id:"owner",visibility:"public"})));
  expect(uploadStoryMedia).toHaveBeenCalledTimes(1);
  expect(uploadStoryMedia).toHaveBeenCalledWith("owner", expect.any(String), file, "image");
});

it("refuses a private draft from a changed account before inserting", async () => {
  render(<Feed />);
  await screen.findByText("Own draft");
  fireEvent.change(screen.getByPlaceholderText(/Share progress/), {target:{value:"My draft"}});
  const insert = vi.fn();
  fake.from.mockReturnValueOnce({insert});
  fake.auth.getUser.mockResolvedValue({data:{user:{id:"other"}}});
  fireEvent.click(screen.getByRole("button", {name:"Save only for me"}));
  await screen.findByText(/Your session changed/);
  expect(insert).not.toHaveBeenCalled();
});

it("checks the account again after gallery upload before posting", async () => {
  const {uploadStoryMedia} = await import("@/lib/supabase/story-upload");
  await selectGalleryPhoto();
  const insert = vi.fn();
  fake.from.mockReturnValueOnce({insert});
  vi.mocked(uploadStoryMedia).mockImplementation(async () => {
    fake.auth.getUser.mockResolvedValue({data:{user:{id:"other"}}});
    return "https://example.invalid/team.png";
  });
  fireEvent.click(screen.getByRole("button", {name:"Publish publicly"}));
  await screen.findByText(/Your session changed/);
  expect(uploadStoryMedia).toHaveBeenCalledTimes(1);
  expect(insert).not.toHaveBeenCalled();
});

it("keeps the Feed readable without offering a post or gallery upload in mentor mode", async () => {
  activeMode = "mentor";
  render(<Feed />);
  await screen.findByText(/Posting is unavailable/);
  expect(screen.getByText("Public")).toBeTruthy();
  expect(screen.queryByLabelText("Story visibility")).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:"Gallery"}));
  expect(screen.queryByLabelText("Choose a photo")).toBeNull();
});

it.each([false, null, "true"])("keeps private composition when the public decision is %s", async decision => {
  publicAllowed = decision;
  render(<Feed />);
  await screen.findByText("Own draft");
  expect(screen.queryByRole("option", {name:"Public"})).toBeNull();
  expect(screen.getByRole("button",{name:"Save only for me"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name:"Gallery"}));
  expect(screen.queryByLabelText("Choose a photo")).toBeNull();
});

it("fails closed on an unavailable decision without losing the private composer",async () => {
  fake.rpc.mockImplementation(async name => {
    if (name === "can_publish_feed_publicly") throw new Error("unavailable");
    return {data:name === "get_feed_page" ? mixed : []};
  });
  render(<Feed />);
  await screen.findByText("Own draft");
  expect(screen.getByRole("button",{name:"Save only for me"})).toBeTruthy();
  expect(screen.queryByRole("option",{name:"Public"})).toBeNull();
});

const decisionId = "00000000-0000-4000-8000-000000000007";
async function openConsent(result: unknown = true) {
  fake.rpc.mockImplementation(async name => {
    if (name === "feed_consent_for_withdrawal") return { data: decisionId };
    if (name === "withdraw_feed_consent") return { data: result };
    return { data: name === "get_feed_page" ? mixed : name === "can_publish_feed_publicly" ? publicAllowed : [] };
  });
  render(<Feed />);
  fireEvent.click(await screen.findByRole("button", { name: "Manage public Feed consent" }));
  return screen.findByRole("button", { name: "Withdraw Feed consent" });
}
it("explains withdrawal, supports cancel and only withdraws the permission reviewed",async () => {
  await openConsent();
  expect(screen.getByText(/cannot recall copies/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Keep my settings"}));
  expect(fake.rpc.mock.calls.some(([name]) => name === "withdraw_feed_consent")).toBe(false);
  fireEvent.change(screen.getByPlaceholderText(/Share progress/), {target:{value:"Unsent text"}});
  fireEvent.change(screen.getByLabelText("Story visibility"), {target:{value:"public"}});
  fireEvent.click(screen.getByRole("button",{name:"Manage public Feed consent"}));
  fireEvent.click(await screen.findByRole("button",{name:"Withdraw Feed consent"}));
  await screen.findByText(/Feed consent withdrawn/);
  expect(fake.rpc).toHaveBeenCalledWith("withdraw_feed_consent",{expected_owner:"owner",expected_decision:decisionId});
  expect(screen.getByDisplayValue("Unsent text")).toBeTruthy();
  expect(screen.queryByRole("option",{name:"Public"})).toBeNull();
  expect(screen.getByRole("button",{name:"Save only for me"})).toBeTruthy();
});
it("does not withdraw after account change",async () => {
  const confirm = await openConsent();
  fake.auth.getUser.mockResolvedValue({data:{user:{id:"other"}}});
  fireEvent.click(confirm);
  await screen.findByText(/Withdrawal was not confirmed/);
  expect(fake.rpc.mock.calls.some(([name]) => name === "withdraw_feed_consent")).toBe(false);
});
it.each([false,"true",null])("does not claim success for an invalid withdrawal response %s",async result => {
  fireEvent.click(await openConsent(result));
  await screen.findByText(/Withdrawal was not confirmed/);
  expect(screen.queryByText(/Feed consent withdrawn/)).toBeNull();
  expect(screen.queryByRole("option",{name:"Public"})).toBeNull();
});
it("allows withdrawal after publishing eligibility has ended",async () => {
  publicAllowed = false;
  fireEvent.click(await openConsent());
  await screen.findByText(/Feed consent withdrawn/);
});
it("offers Share for current stories but not withdrawn history after renewal", async () => {
  const mine = [row("Old story","public","owner"),row("Current story","public","owner")];
  fake.rpc.mockImplementation(async name => {
    if (name === "get_feed_page") return {data:mine};
    if (name === "my_shareable_feed_stories") return {data:["Current story"]};
    return {data:name === "can_publish_feed_publicly" ? true : []};
  });
  render(<Feed/>);
  await screen.findByText("Old story");
  expect(screen.getByText("Current story")).toBeTruthy();
  expect(screen.getAllByRole("button",{name:"Share"})).toHaveLength(1);
  expect(screen.getByText(/Sharing unavailable/)).toBeTruthy();
});

it("removes withdrawn public stories from open Feed and News pages while preserving private work",async()=>{
  vi.useFakeTimers();
  try {
    const fakeRows=[row("Public","public"),row("Own draft","private","owner")];
    let approved=true;
    fake.rpc.mockImplementation(async name=>({data:name==="get_feed_page"?fakeRows:
      name==="current_public_feed_ids"&&approved?["Public"]:[]}));
    render(<><Feed/><PublicFeed/></>);
    await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
    expect(screen.getAllByText("Public").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Own draft")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/Share progress/),{target:{value:"Still working"}});
    approved=false;
    await act(async()=>{await vi.advanceTimersByTimeAsync(25000);});
    expect(screen.queryByText("Public")).toBeNull();
    expect(screen.getByText("Own draft")).toBeTruthy();
    expect(screen.getByDisplayValue("Still working")).toBeTruthy();
  } finally {vi.useRealTimers();}
});

it("renders only the matching video route, never a legacy poster or another story URL",async()=>{
  const id="00000000-0000-4000-8000-000000000002";
  const url="/api/social/media/"+id;
  const item={...row(id,"public"),media_type:"video",media_url:url,image_url:"https://example.invalid/legacy.jpg"};
  fake.rpc.mockImplementation(async name=>({data:name==="get_feed_page"?[item]:name==="current_public_feed_ids"?[id]:[]}));
  const view=render(<PublicFeed/>);
  const video=await screen.findByLabelText("Published Playbook story video");
  expect(video.getAttribute("src")).toBe(url);
  expect(view.container.innerHTML).not.toContain("example.invalid");
  view.unmount();
  item.media_url=url+"-other";
  render(<PublicFeed/>);
  await screen.findByTestId("public-news-post");
  expect(screen.queryByLabelText("Published Playbook story video")).toBeNull();
});
