// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/social/media/[id]/route";

vi.mock("server-only", () => ({}));
const { row, rpc } = vi.hoisted(() => ({row: vi.fn(), rpc: vi.fn()}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    rpc,
    from: () => ({select() {return this;}, eq() {return this;}, maybeSingle: row}),
  }),
}));
const id="11111111-1111-4111-8111-111111111111";
const owner="22222222-2222-4222-8222-222222222222";
const url="/api/social/media/"+id;
const get = (range = "") => GET(new Request("https://example.invalid"+url, {
  headers: range ? {range} : {},
}), {params:Promise.resolve({id})});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.resetAllMocks();});

it.each(["image","video"])("rechecks each %s read before accessing private storage", async kind=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","synthetic");
  const storage=vi.fn().mockResolvedValue(new Response("abc",{status:206,headers:{
    "Content-Type":kind==="image"?"image/png":"video/mp4","Content-Range":"bytes 0-2/10",
  }}));
  vi.stubGlobal("fetch",storage);
  row.mockResolvedValueOnce({data:{user_id:owner,media_type:kind,[kind==="video"?"media_url":"image_url"]:url}})
     .mockResolvedValueOnce({data:null})
     .mockResolvedValueOnce({error:{message:"offline"}});
  rpc.mockResolvedValue({data:true});
  const first=await get("bytes=0-2");
  expect(first.status).toBe(206);
  expect(first.headers.get("cache-control")).toContain("no-store");
  expect(first.headers.get("content-range")).toBe("bytes 0-2/10");
  expect(first.headers.has("location")).toBe(false);
  expect(await first.text()).toBe("abc");
  expect((await get("bytes=3-")).status).toBe(404);
  expect((await get()).status).toBe(404);
  expect(storage).toHaveBeenCalledTimes(1);
  expect(storage.mock.calls[0][0].pathname).toBe("/storage/v1/object/authenticated/story-"+kind+"s/"+owner+"/feed/"+id);
});

it("never reads storage for a mismatched object or invalid range", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic");
  const storage = vi.fn();
  vi.stubGlobal("fetch", storage);
  const post = { user_id: owner, media_type: "image", image_url: url };
  row.mockResolvedValueOnce({ data: { ...post, image_url: url + "-other" } })
    .mockResolvedValueOnce({ data: post });
  expect((await get()).status).toBe(404);
  expect((await get("bytes=1-2,4-6")).status).toBe(404);
  expect(storage).not.toHaveBeenCalled();
});

it.each([false,null,"true"])("refuses invalid public permission %s before storage",async data=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","synthetic");
  const storage=vi.fn();
  vi.stubGlobal("fetch",storage);
  row.mockResolvedValue({data:{user_id:owner,media_type:"image",image_url:url}});
  rpc.mockResolvedValue({data});
  expect((await get()).status).toBe(404);
  expect(rpc).toHaveBeenCalledWith("is_public_feed_story",{story_id:id,expected_author:owner});
  expect(storage).not.toHaveBeenCalled();
});

it.each(["withdrawn","offline","aborted"])("cancels an unreleased range when access changes during storage lookup: %s",async reason=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","synthetic");
  const controller=new AbortController();
  const cancel=vi.fn();
  row.mockResolvedValue({data:{user_id:owner,media_type:"image",image_url:url}});
  rpc.mockResolvedValueOnce({data:true});
  if(reason==="offline") rpc.mockRejectedValueOnce(new Error("offline"));
  else rpc.mockResolvedValueOnce({data:reason==="aborted"});
  vi.stubGlobal("fetch",async ()=>{
    if(reason==="aborted") controller.abort();
    return new Response(new ReadableStream({cancel}),{status:206,headers:{
      "Content-Type":"image/png","Content-Range":"bytes 0-2/10",
    }});
  });
  const response=await GET(new Request("https://example.invalid"+url,{
    signal:controller.signal,headers:{range:"bytes=0-2"},
  }),{params:Promise.resolve({id})});
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(response.status).toBe(404);
  expect(response.headers.has("content-range")).toBe(false);
  expect(await response.text()).toBe("");
});

it("does no work for an already abandoned request",async()=>{
  const controller=new AbortController();
  controller.abort();
  const response=await GET(new Request("https://example.invalid"+url,{signal:controller.signal}),{params:Promise.resolve({id})});
  expect(response.status).toBe(404);
  expect(row).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
