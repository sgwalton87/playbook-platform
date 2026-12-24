import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";


const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  Vary: "Cookie, Range",
};
const deny = () => new Response(null, { status: 404, headers });

export async function readVisibleStory(id: string, range: string | null, signal: AbortSignal) {
  if (signal.aborted || !uuid.test(id)) return deny();
  try {
    const db = await createServerSupabaseClient();
    // Use the viewer's RLS boundary even for byte ranges. Owner access to a
    // moderated post must not make its public media route available.
    const { data: post, error } = await db.from("feed_posts")
      .select("user_id,media_type,image_url,media_url")
      .eq("id", id).eq("visibility", "public").eq("moderation_state", "visible").maybeSingle();
    if (error || !post || !uuid.test(post.user_id)) return deny();
    const video = post.media_type === "video";
    if (!video && post.media_type !== "image") return deny();
    if ((video ? post.media_url : post.image_url) !== "/api/social/media/" + id) return deny();

    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) return deny();
    const bucket = video ? "story-videos" : "story-images";
    if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return deny();
    const stillPublic = async () => {
      if (signal.aborted) return false;
      try {
        const result = await db.rpc("is_public_feed_story", {
          story_id: id, expected_author: post.user_id,
        });
        return !signal.aborted && !result.error && result.data === true;
      } catch {
        return false;
      }
    };
    if (!(await stillPublic())) return deny();
    // Fixed bucket and UUID components only. Never follow redirects with the
    // server credential and never return a reusable storage URL to the caller.
    const upstream = await fetch(new URL("/storage/v1/object/authenticated/" + bucket + "/" + post.user_id + "/feed/" + id, base), {
      cache: "no-store", redirect: "error", signal,
      headers: { apikey: key, Authorization: "Bearer " + key, ...(range ? { Range: range } : {}) },
    });
    const mime = upstream.headers.get("content-type")?.split(";")[0] ?? "";
    const allowed = video ? ["video/mp4","video/webm","video/quicktime"] : ["image/jpeg","image/png","image/webp"];
    // A withdrawal or block can commit while Storage is preparing the response.
    // Cancel unopened bytes on any failure before handing the stream to Next.
    if (![200, 206].includes(upstream.status) || !allowed.includes(mime) || !(await stillPublic())) {
      await upstream.body?.cancel();
      return deny();
    }
    const response = new Headers(headers);
    response.set("Content-Type", mime);
    for (const name of ["content-length", "content-range", "accept-ranges"]) {
      const value = upstream.headers.get(name);
      if (value) response.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: response });
  } catch {
    return deny();
  }
}
