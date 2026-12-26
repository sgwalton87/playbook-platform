import type { NextRequest } from "next/server";
import { privateResponse } from "@/lib/pbos/private-response";
import { requireUser } from "@/lib/supabase/server";
import { currentGroupChoices, groupId } from "@/lib/messages/group-choices";

const unavailable = (status = 503) => privateResponse({ error: "Check group permissions again." }, { status });

async function choices(request?: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    let change: {caseId:string; purpose:"discovery"|"contact"; allowed:boolean} | undefined;
    if (request) {
      const body = await request.json().catch(() => null);
      if (!body || !groupId(body.caseId) || typeof body.allowed !== "boolean" ||
          !["discovery","contact"].includes(body.purpose) ||
          Object.keys(body).some(key => !["viewerId","caseId","purpose","allowed"].includes(key))) {
        return privateResponse({ error: "Invalid group permission choice." }, { status: 400 });
      }
      if (body.viewerId !== user.id) return unavailable(403);
      change = { caseId:body.caseId, purpose:body.purpose, allowed:body.allowed };
      // Never delay a withdrawal for a preflight read. The RPC checks the case and actor.
      const result = await supabase.rpc("set_supervised_group_choice", {
        p_case_id: change.caseId, p_purpose: change.purpose, p_allowed: change.allowed,
      });
      if (result.error) return unavailable(result.error.code === "42501" ? 403 : 503);
    }
    const result = await supabase.rpc("get_supervised_group_choices");
    if (result.error) return unavailable(result.error.code === "42501" ? 403 : 503);
    const rows = currentGroupChoices(result.data);
    if (!rows) return unavailable();
    if (!change) return privateResponse({ viewerId:user.id, choices:rows });
    const saved = rows.find(row => row.case_id === change.caseId);
    if (!saved || saved[change.purpose] !== change.allowed) return unavailable();
    return privateResponse({ ok:true, viewerId:user.id, ...change });
  } catch {
    return unavailable();
  }
}

export async function GET() { return choices(); }
export async function POST(request: NextRequest) { return choices(request); }
