import { afterEach, expect, it, vi } from "vitest";
import { profileStories } from "@/lib/feed/profile-stories";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabaseClient", () => ({supabase:{rpc}}));
afterEach(() => vi.resetAllMocks());
const id = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const path = "/api/social/media/" + id;
const story = {id,user_id:"maple",visibility:"public",moderation_state:"visible",media_type:"image",image_url:path};
it("includes only the requested profile's visible public stories and their matching media", async () => {
  const result=await profileStories([story,{...story,user_id:"peer"},{...story,visibility:"private"},
    {...story,moderation_state:"hidden"},{...story,moderation_state:null},{...story,id:other},
    {...story,image_url:"https://example.invalid/legacy.jpg"},{...story,image_url:path+"?copy=1"}],"maple","peer");
  expect(result.map(p=>p.image_url)).toEqual([path]);
  expect(rpc).not.toHaveBeenCalled();
});
it("keeps permitted text without rendering an unverified legacy URL", async () => {
  const result=await profileStories([{...story,image_url:"https://example.invalid/old",body:"Story"}],"maple","");
  expect(result).toMatchObject([{body:"Story",image_url:null}]);
});
it("limits the owner's public view to the current permission and fails closed during outages",async()=>{
  rpc.mockResolvedValueOnce({data:[other]}).mockRejectedValueOnce(new Error("unavailable"));
  const rows=[story,{...story,id:other,image_url:"/api/social/media/"+other}];
  expect((await profileStories(rows,"maple","maple")).map(p=>p.id)).toEqual([other]);
  expect(rpc).toHaveBeenCalledWith("my_shareable_feed_stories",{story_ids:[id,other]});
  expect(await profileStories(rows,"maple","maple")).toEqual([]);
});
