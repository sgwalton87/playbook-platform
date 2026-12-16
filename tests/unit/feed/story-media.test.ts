// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/social/media/[id]/route";

vi.mock("server-only", () => ({}));
const { row } = vi.hoisted(() => ({row: vi.fn()}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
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
