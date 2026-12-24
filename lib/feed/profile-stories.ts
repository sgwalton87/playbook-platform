import { shareableOwnStories } from "./publication";

export type ProfileStory = {
  id: string;
  created_at: string;
  title: string;
  body: string;
  image_url: string | null;
  like_count: number;
  comment_count: number;
};

// Input must come from a viewer-scoped Feed read, never a storage listing
// or change payload. The author's own RLS history also includes revoked rows.
export async function profileStories(rows: unknown, profile: string, viewer: string): Promise<ProfileStory[]> {
  if (!profile || !Array.isArray(rows)) return [];
  const stories: ProfileStory[] = [];
  for (const raw of rows.slice(0,50)) {
    if (!raw || typeof raw !== "object") continue;
    const row: Record<string,unknown> = raw;
    if (row.user_id !== profile || row.visibility !== "public" || row.moderation_state !== "visible") continue;
    if (typeof row.id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.id)) continue;
    const path = "/api/social/media/" + row.id;
    const image = row.media_type === "image" && row.image_url === path ? path : null;
    const title = typeof row.title === "string" ? row.title : "";
    const body = typeof row.body === "string" ? row.body : "";
    if (!image && !title.trim() && !body.trim()) continue;
    stories.push({
      id:row.id, title, body, image_url:image,
      created_at: typeof row.created_at === "string" ? row.created_at : "",
      like_count: typeof row.like_count === "number" ? row.like_count : 0,
      comment_count: typeof row.comment_count === "number" ? row.comment_count : 0,
    });
  }
  if (viewer !== profile) return stories;
  const current = await shareableOwnStories(stories.map(item => item.id));
  return stories.filter(item => current.has(item.id));
}
