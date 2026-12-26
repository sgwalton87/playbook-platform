import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { COMMUNITY_POLICY_VERSION as version } from "@/lib/trust/communityStandards";
import { receiptInstant } from "@/lib/trust/communityReceipt";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers });
const unavailable = () => fail(503, "Check the agreement status before continuing.");

async function status(request?: NextRequest) {
  try {
    const {supabase, user} = await requireUser();
    if (!user) return fail(401, "Sign in to review the community agreement.");
    let savedInstant: string | null = null;
    if (request) {
      const body = await request.json().catch(() => null);
      if (!body || body.version !== version || body.acknowledged !== true ||
          Object.keys(body).some(key => !["accountId", "version", "acknowledged"].includes(key))) {
        return fail(400, "Read and acknowledge the current community standards.");
      }
      if (body.accountId !== user.id) return fail(403, "Reopen the agreement for your account.");
      const saved = await supabase.rpc("accept_verification_community_policy", { requested_version: version });
      if (saved.error) return fail(403, "Agreement could not be confirmed.");
      savedInstant = receiptInstant(saved.data);
      if (!savedInstant) return unavailable();
    }
    const result = await supabase.from("verification_community_consents")
      .select("user_id,policy_version,accepted_at")
      .eq("user_id", user.id).eq("policy_version", version).maybeSingle();
    if (result.error) return unavailable();
    const row = result.data;
    if (row === null && !request) {
      return NextResponse.json({accountId:user.id, accepted:false, version, acceptedAt:null}, {headers});
    }
    if (!row) return unavailable();
    const instant = receiptInstant(row.accepted_at);
    if (!instant || row.user_id !== user.id || row.policy_version !== version ||
        (request && instant !== savedInstant)) return unavailable();
    return NextResponse.json({accountId:user.id, accepted:true, version, acceptedAt:row.accepted_at}, {headers});
  } catch {
    return unavailable();
  }
}

export async function GET() { return status(); }
export async function POST(request: NextRequest) { return status(request); }
