import { supabase } from "@/lib/supabaseClient";

export async function uploadStoryMedia(owner: string, id: string, file: File, kind: "image" | "video") {
  const bucket = kind === "video" ? "story-videos" : "story-images";
  const path = owner + "/feed/" + id;
  const upload = await supabase.storage.from(bucket).upload(path, file, { cacheControl: "0", upsert: false });
  if (upload.error) throw new Error(upload.error.message);
  return "/api/social/media/" + id;
}
