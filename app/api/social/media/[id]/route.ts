import { readVisibleStory } from "@/lib/supabase/story-reader.server";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return readVisibleStory(id, request.headers.get("range"), request.signal);
}
