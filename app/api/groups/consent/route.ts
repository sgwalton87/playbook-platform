import type { NextRequest } from "next/server";
import { privateResponse } from "@/lib/pbos/private-response";
import { requireUser } from "@/lib/supabase/server";

export async function GET() {
  const { supabase, user } = await requireUser();
  if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
  const result = await supabase.rpc("get_supervised_group_choices");
  if (result.error) return privateResponse({ error: "Group permissions are unavailable." }, { status: 403 });
  return privateResponse({ choices: result.data ?? [] });
}

export async function POST(request: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.caseId !== "string" || typeof body.allowed !== "boolean"
      || !["discovery", "contact"].includes(body.purpose)) {
    return privateResponse({ error: "Invalid group permission choice." }, { status: 400 });
  }
  const result = await supabase.rpc("set_supervised_group_choice", {
    p_case_id: body.caseId,
    p_purpose: body.purpose,
    p_allowed: body.allowed,
  });
  if (result.error) return privateResponse({ error: "Group permissions are unavailable." }, { status: 403 });
  return privateResponse({ ok: true });
}
