import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/supabase/server";

const REVIEW_TYPES = new Set([
  "coach",
  "educator",
  "counselor",
  "district",
  "recruiting",
  "admissions",
  "employer",
  "brand-partner",
  "community-partner",
  "athlete-abroad",
  "athlete-evidence",
]);

const DECISIONS = new Set(["under_review", "approved", "rejected"]);

function reviewJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function GET() {
  const { supabase, user } = await requireUser();
  if (!user) return reviewJson({ error: "Unauthorized" }, 401);

  const { data, error } = await supabase.rpc("get_verification_review_queue");
  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    return reviewJson({ error: status === 403 ? "Reviewer authority required." : "Unable to load the verification queue." }, status);
  }

  return reviewJson({ requests: data || [] });
}

export async function PATCH(req: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) return reviewJson({ error: "Unauthorized" }, 401);

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return reviewJson({ error: "Invalid verification review request." }, 400);
  }
  const input = body as Record<string, unknown>;
  const requestType = typeof input.requestType === "string" ? input.requestType : "";
  const requestId = typeof input.requestId === "string" ? input.requestId : "";
  const decision = typeof input.decision === "string" ? input.decision : "";
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 4000) : null;

  if (!REVIEW_TYPES.has(requestType) || !requestId || !DECISIONS.has(decision)) {
    return reviewJson({ error: "Invalid verification review request." }, 400);
  }

  if ((decision === "approved" || decision === "rejected") && !notes) {
    return reviewJson({ error: "A decision reason is required to approve or reject verification." }, 400);
  }

  if (requestType === "brand-partner") return reviewJson({ error: "Use the Brand Partner review-and-communication workflow." }, 409);

  const { data, error } = await supabase.rpc("review_verification_request", {
    requested_type: requestType,
    requested_id: requestId,
    requested_decision: decision,
    requested_notes: notes || null,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 400;
    const message = status === 403 ? "Reviewer authority required."
      : status === 404 ? "Verification request not found." : "Unable to record the review. Refresh the queue before retrying.";
    return reviewJson({ error: message }, status);
  }

  return reviewJson({ review: data });
}
