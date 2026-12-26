import { createClient } from "@supabase/supabase-js";
import { isRecordPublicationValue, recordPublicationFields, sharedRecordProvenanceLabels } from "@/lib/record/publication";
import { getPlaybookPublicSupabaseConfig } from "@/lib/supabase/publicConfig";

const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

function escapeHtml(value: string | number) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function page(title: string, body: string, status: number) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`, { status, headers });
}

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token)) {
    return page("Record unavailable", "", 404);
  }
  try {
    const { url, publishableKey } = getPlaybookPublicSupabaseConfig();
    const client = createClient(url, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await client.rpc("read_record_publication", { link_token: token });
    if (error) return page("Record temporarily unavailable", "", 503);
    if (data === null || (Array.isArray(data) && !data.length)) return page("Record unavailable", "", 404);

    if (!Array.isArray(data) || !data.every(isRecordPublicationValue)) return page("Record temporarily unavailable", "", 503);
    const values = data.map((item) => {
      const details = sharedRecordProvenanceLabels(item).map((label) => `<p>${escapeHtml(label)}</p>`).join("");
      return `<div><dt>${recordPublicationFields[item.field]}</dt><dd>${escapeHtml(item.value)}${details}</dd></div>`;
    }).join("");
    return page("Digital Scholar Record", `<dl>${values}</dl>`, 200);
  } catch {
    return page("Record temporarily unavailable", "<p>Try opening the link again later.</p>", 503);
  }
}
