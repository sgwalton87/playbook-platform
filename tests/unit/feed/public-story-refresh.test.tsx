import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { publicStoryIds, storyMediaPath, usePublicStoryRefresh } from "@/lib/feed/usePublicStoryRefresh";

const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabaseClient",()=>({supabase:{rpc}}));
afterEach(()=>{cleanup();vi.useRealTimers();vi.resetAllMocks();});

it("matches exact media paths without rendering legacy storage URLs",()=>{
  const id="11111111-1111-4111-8111-111111111111";
  const path="/api/social/media/"+id;
  expect(storyMediaPath(id,path)).toBe(path);
  for (const url of [path+"?copy=1","https://example.invalid/"+id,null,"/api/social/media/different"]) {
    expect(storyMediaPath(id,url)).toBeNull();
  }
});
it("uses bounded unique batches and rejects malformed or unrelated results",async()=>{
  rpc.mockImplementation(async (_,args)=>({data:args.story_ids}));
  const ids=Array.from({length:101},(_,i)=>String(i));
  expect((await publicStoryIds([...ids,...ids])).size).toBe(101);
  expect(rpc.mock.calls.map(call=>call[1].story_ids.length)).toEqual([100,1]);
  rpc.mockResolvedValueOnce({data:["other"]});
  await expect(publicStoryIds(["one"])).rejects.toThrow();
});
it("expires only the checked rows on timeout and ignores late results after pagination",async()=>{
  vi.useFakeTimers();
  const result=Promise.withResolvers<{data:string[]}>();
  const remove=vi.fn();
  rpc.mockReturnValueOnce(result.promise);
  const view=renderHook(({ids})=>usePublicStoryRefresh(ids,remove),{initialProps:{ids:["one"]}});
  await act(async()=>{await vi.advanceTimersByTimeAsync(25000);});
  view.rerender({ids:["one","two"]});
  await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
  expect(remove).toHaveBeenCalledWith(new Set(["one"]));
  await act(async()=>result.resolve({data:["one"]}));
  expect(remove).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
