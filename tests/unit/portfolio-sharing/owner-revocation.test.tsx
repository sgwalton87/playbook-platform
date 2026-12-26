import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import NILMediaKitPage from "@/app/recruiting/nil/media-kit/page";

import { NextRequest } from "next/server";
import { POST } from "@/app/api/portfolio/shares/route";

const serverAuth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: serverAuth }));

const { rpc, list, router } = vi.hoisted(() => ({
  rpc: vi.fn(), list: vi.fn(), router: { replace: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => '/recruiting/nil/media-kit' }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    rpc,
    auth: { getUser: async () => ({ data: { user: { id: "fixture" } } }) },
    from: (table:string) => {
      let after="";
      let exact=false;
      const filters:Record<string,string>={};
      const query = {
        select: (_fields:string,options?:{count?:string}) => {exact=options?.count==="exact";return query;},
        eq: (field:string,value:string) => {filters[field]=value;return query;},
        order: () => query, limit: () => query,
        gt: (_field:string,id:string) => {after=id;return query;},
        then: (done:(v:unknown)=>void,fail:(reason:unknown)=>void) => {
          if(table!=="portfolio_shares") return done({count:0});
          return Promise.resolve(list(after,filters)).then(result=>
            done({count:exact ? result?.data?.length : null,...result}),fail);
        },
        maybeSingle: async () => ({ data: null }),
      };
      return query;
    },
  },
}));
const share = { share_id: "a".repeat(64), status: "active", expires_at: null,
  created_at: "2026-12-20T00:00:00Z", packet: {}, target_use: "nil" };

const transport = vi.fn(async (path: string, init: RequestInit) => {
  if (path !== "/api/portfolio/shares" || init.method !== "POST") throw new Error("Unexpected request");
  return POST(new NextRequest("https://example.invalid" + path, {method:"POST",headers:init.headers,body:init.body}));
});
const profile = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", transport);
  profile.mockResolvedValue({data:{id:"fixture",role:"scholar-athlete",onboarding_completed:true,is_active:true}});
  serverAuth.mockResolvedValue({user:{id:"fixture"},supabase:{
    rpc, from:()=>({select:()=>({eq:()=>({maybeSingle:profile})})}),
  }});
});
afterEach(() => {
  cleanup();
  list.mockReset();
  rpc.mockReset();
  profile.mockReset();
  serverAuth.mockReset();
  transport.mockClear();
  vi.unstubAllGlobals();
});

async function start() {
  list.mockResolvedValueOnce({ data: [share] });
  render(<NILMediaKitPage />);
  const button = await screen.findByRole("button", { name: "Revoke" }, { timeout: 5000 });
  await act(async () => { fireEvent.click(button); });
}

function hidden() {
  expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Preview" })).toBeNull();
}

it("withdraws link actions during revocation and preserves confirmed withdrawal when refresh fails", async () => {
  const pending = Promise.withResolvers<{ data: boolean }>();
  rpc.mockReturnValueOnce(pending.promise);
  await start();
  list.mockRejectedValueOnce(new Error("private detail"));
  hidden();
  await act(async () => { pending.resolve({ data: true }); });
  expect((await screen.findByRole("alert")).textContent).toMatch(/revoked/i);
  expect(screen.getByText("Revoked")).toBeTruthy();
  expect(screen.queryByText(/private detail/)).toBeNull();
  hidden();
});

it.each(["exception", "unconfirmed"])("keeps a failed %s result visibly uncertain", async (reason) => {
  if (reason === "exception") rpc.mockRejectedValueOnce(new Error("private detail"));
  else rpc.mockResolvedValueOnce({data:false});
  await start();
  expect((await screen.findByRole("alert")).textContent).toMatch(/may still work/i);
  expect(screen.queryByText("Revoked")).toBeNull();
  expect(screen.queryByText(/private detail/)).toBeNull();
  hidden();
});

it("describes signed-out access and the difference between blocking and revoking before sharing", async () => {
  list.mockResolvedValueOnce({ data: [share] });
  render(<NILMediaKitPage />);
  const button = await screen.findByRole("button", { name: "Create NIL media kit share" });
  const note = document.getElementById(button.getAttribute("aria-describedby") ?? "");
  expect(note?.textContent).toMatch(/without signing in/i);
  expect(note?.textContent).toMatch(/block/i);
  expect(note?.textContent).toMatch(/revoke/i);
});

it("keeps confirmed links withdrawn even when the list still says active", async () => {
  rpc.mockResolvedValueOnce({ data: true });
  list.mockResolvedValue({ data: [share] });
  await start();
  expect(screen.getByText("Revoked")).toBeTruthy();
  expect(rpc).toHaveBeenCalledWith("revoke_portfolio_share", { requested_share_id: share.share_id });
  hidden();
});

async function createKit() {
  render(<NILMediaKitPage />);
  const button = await screen.findByRole("button", { name: "Create NIL media kit share" });
  await act(async () => { fireEvent.click(button); });
}

it.each(["stale", "offline"])("checks %s results without publishing twice", async reason => {
  const current = { ...share, share_id: "b".repeat(64) };
  list.mockResolvedValueOnce({ data: [share] });
  if (reason === "offline") list.mockRejectedValueOnce(new Error("private detail"));
  else list.mockResolvedValueOnce({ data: [share] });
  rpc.mockImplementationOnce(async (_,args) => ({data:[{...current,expires_at:args.requested_expires_at}]}));
  await createKit();
  expect(screen.queryByText(/your link is ready/i)).toBeNull();
  expect(screen.queryByText(/private detail/)).toBeNull();
  list.mockResolvedValueOnce({ data: [share, current] });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check saved links" })); });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/your link is ready/i)).toBeTruthy();
  expect(screen.getAllByRole("link", {name:"Preview"})[0].getAttribute("href")).toBe("/portfolio/"+current.share_id);
  expect(screen.getAllByRole("button", {name:"Copy link"})).toHaveLength(2);
});

it.each(["expired", "revoked"])("never promotes %s links", async reason => {
  const row = reason === "expired" ? {...share, expires_at:"2001-01-01T00:00:00Z"} : {...share, status:reason};
  list.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:[row]});
  rpc.mockImplementationOnce(async (_,args) => ({data:[{...share,expires_at:args.requested_expires_at}]}));
  await createKit();
  expect(screen.queryByText(/your link is ready/i)).toBeNull();
  expect(screen.getByRole("alert").textContent).toMatch(/no longer active/);
  hidden();
});

it("checks the list after a lost response and never guesses which link was created", async () => {
  list.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:[share]});
  rpc.mockRejectedValueOnce(new Error("private detail"));
  await createKit();
  await act(async () => { fireEvent.click(screen.getByRole("button",{name:"Check saved links"})); });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/your link is ready/i)).toBeNull();
  expect(screen.getByRole("link",{name:"Preview"})).toBeTruthy();
});

it("offers a read-only retry instead of an empty list and a second publication on load failure", async () => {
  list.mockRejectedValueOnce(new Error("private detail")).mockResolvedValueOnce({data:[share]});
  render(<NILMediaKitPage />);
  await screen.findByRole("alert");
  expect(screen.queryByText(/private detail|no media-kit shares yet/i)).toBeNull();
  expect(screen.queryByRole("button",{name:"Create NIL media kit share"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Retry loading links"}));
  expect(await screen.findByRole("button",{name:"Revoke"})).toBeTruthy();
  expect(list).toHaveBeenCalledTimes(2);
  expect(rpc).not.toHaveBeenCalled();
});

it("keeps older revocation controls accessible through a short page and sorts newest first",async()=>{
  const recent={...share,share_id:"b".repeat(64),created_at:"2026-12-22T01:00:00Z"};
  list.mockResolvedValueOnce({data:[share],count:2}).mockResolvedValueOnce({data:[recent],count:1});
  render(<NILMediaKitPage />);
  const links=await screen.findAllByRole("link",{name:"Preview"});
  expect(links.map(a=>a.getAttribute("href"))).toEqual([recent,share].map(row=>"/portfolio/"+row.share_id));
  expect(list).toHaveBeenLastCalledWith(share.share_id,{scholar_id:"fixture",target_use:"nil"});
  expect(screen.getAllByRole("button",{name:"Revoke"})).toHaveLength(2);
});

it.each(["repeat","empty","drift","unknown"])("blocks publication if link history is incomplete (%s)",async mode=>{
  list.mockResolvedValueOnce({data:[share],count:2}).mockResolvedValueOnce({
    data:mode==="empty"?[]:[{...share,share_id:mode==="repeat"?share.share_id:"b".repeat(64)}],
    count:mode==="unknown"?null:mode==="drift"?2:1,
  });
  render(<NILMediaKitPage />);
  await screen.findByRole("button",{name:"Retry loading links"});
  hidden();
  expect(rpc).not.toHaveBeenCalled();
});

it("removes sharing actions at expiry while the page stays open and leaves permanent links available",async()=>{
  vi.useFakeTimers();
  try {
    const later={...share,share_id:"b".repeat(64)};
    list.mockResolvedValueOnce({data:[{...share,expires_at:new Date(Date.now()+10000).toISOString()},later]});
    await act(async()=>{render(<NILMediaKitPage />);});
    expect(screen.getAllByRole("link",{name:"Preview"})).toHaveLength(2);
    await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(screen.getByRole("link",{name:"Preview"}).getAttribute("href")).toBe("/portfolio/"+later.share_id);
    expect(screen.getAllByRole("button",{name:"Copy link"})).toHaveLength(1);
    expect(rpc).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it.each(["disabled", "switched"])("prevents creation for a %s account at the server", async reason => {
  list.mockResolvedValue({data:[]});
  if (reason === "disabled") profile.mockResolvedValue({data:{id:"fixture",role:"scholar-athlete",onboarding_completed:true,is_active:false}});
  else serverAuth.mockResolvedValue({user:{id:"another"},supabase:{rpc}});
  await createKit();
  expect(rpc).not.toHaveBeenCalled();
  expect(transport).toHaveBeenCalledOnce();
  expect(screen.getByRole("alert").textContent).toMatch(/active learner account/);
  expect(screen.queryByText(/your link is ready/i)).toBeNull();
});

it("does not promote a link with a missing expiration or repeat the command",async()=>{
  list.mockResolvedValueOnce({data:[]}).mockResolvedValue({data:[share]});
  rpc.mockResolvedValueOnce({data:[share]});
  await createKit();
  expect(screen.queryByText(/your link is ready/i)).toBeNull();
  expect(transport).toHaveBeenCalledOnce();
  const body=JSON.parse(String(transport.mock.calls[0][1].body));
  expect(body).toMatchObject({scholarId:"fixture",targetUse:"nil",packet:{include_bio:true}});
  expect(Date.parse(body.expiresAt)).toBeGreaterThan(Date.now());
  await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Check saved links"})));
  expect(transport).toHaveBeenCalledOnce();
  expect(rpc).toHaveBeenCalledOnce();
  expect(screen.queryByText(/your link is ready/i)).toBeNull();
});
