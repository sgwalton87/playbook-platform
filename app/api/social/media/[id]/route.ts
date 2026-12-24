import { readVisibleStory } from "@/lib/supabase/story-reader.server";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (request.signal.aborted) return new Response(null, {status:404,headers:{"Cache-Control":"private, no-store"}});
  const { id } = await context.params;
  return readVisibleStory(id, request.headers.get("range"), request.signal);
}
