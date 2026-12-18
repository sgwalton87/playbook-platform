import { createServerSupabaseClient } from "@/lib/supabase/server";
import { recordPublicationFields } from "@/lib/record/publication";
import { isRecordStory } from "@/lib/feed/recordStories";

const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

function page(title: string, body: string, status: number) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`, { status, headers });
}

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token)) {
    return page("Story unavailable", "", 404);
  }
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("read_feed_record_story", { story_id: token });
  if (error) return page("Story temporarily unavailable", "", 503);
  if (!data) return page("Story unavailable", "", 404);
  if (!isRecordStory(data)) return page("Story temporarily unavailable", "", 503);

  const fields = data.fields.map(({ field, value }) => {
    const safeValue = String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `<div><dt>${recordPublicationFields[field]}</dt><dd>${safeValue}</dd></div>`;
  }).join("");
  return page("Record accomplishment", `<dl>${fields}</dl>`, 200);
}
