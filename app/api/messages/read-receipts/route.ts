import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { privateResponse } from "@/lib/pbos/private-response";

const identifier = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const unavailable = (code?:string) => privateResponse(
  {error:"Read status unavailable. Refresh the conversation."},
  {status:code === "42501" ? 403 : 503},
);

async function receiptsFor(request:NextRequest, mark:boolean) {
  try {
    const {supabase,user} = await requireUser();
    if (!user) return privateResponse({error:"Authentication required."},{status:401});
    if (request.headers.get("X-Playbook-Viewer") !== user.id) return unavailable("42501");
    const conversationId:unknown = mark
      ? (await request.json().catch(() => null))?.conversationId
      : request.nextUrl.searchParams.get("conversationId");
    if (typeof conversationId !== "string" || !identifier.test(conversationId)) {
      return privateResponse({error:"A conversation identifier is required."},{status:400});
    }
    const args = {p_conversation_id:conversationId};
    let readAt: string | undefined;
    if (mark) {
      const marked = await supabase.rpc("mark_governed_conversation_read",args);
      if (marked.error) return unavailable(marked.error.code);
      if (typeof marked.data !== "string" || !/^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(marked.data) ||
          !Number.isFinite(Date.parse(marked.data))) return unavailable();
      readAt = marked.data;
    }
    // Recheck authority through the aggregate RPC even after a successful write.
    const result = await supabase.rpc("get_governed_message_read_receipts",args);
    if (result.error) return unavailable(result.error.code);
    if (!Array.isArray(result.data)) return unavailable();
    const receipts:Record<string,number> = {};
    for (const row of result.data) {
      const id = row?.message_id;
      const value = row?.read_count;
      const count = typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) ? Number(value) : value;
      if (typeof id !== "string" || !identifier.test(id) || Object.hasOwn(receipts,id) ||
          !Number.isSafeInteger(count) || count < 0) return unavailable();
      receipts[id] = count;
    }
    return privateResponse({currentUserId:user.id,conversationId,receipts,readAt});
  } catch {
    return unavailable();
  }
}

export async function GET(request: NextRequest) { return receiptsFor(request,false); }
export async function POST(request: NextRequest) { return receiptsFor(request,true); }
