import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority, type LearnerRole } from "@/lib/auth/learner-authority";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const reply = (status: number, data: object = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function handle(request: Request, write: boolean) {
  const { user, supabase } = await requireUser();
  if (!user) return reply(401);
  if (request.headers.get("x-record-owner") !== user.id) return reply(403);
  const eligibility = {requireOnboarding:true, requireActiveOwner:true};
  let pathway: LearnerRole;
  try {
    pathway = await requireLearnerAuthority(supabase, user.id, eligibility);
  } catch {
    return reply(403);
  }
  if (!write) {
    const { data, error } = await supabase.rpc("read_record_summary", { expected_owner: user.id });
    if (error?.code === "42501") return reply(403);
    if (error || !Array.isArray(data)) return reply(503);
    try {
      const confirmed = await requireLearnerAuthority(supabase, user.id, eligibility);
      if (confirmed !== pathway) return reply(403);
    } catch {
      return reply(403);
    }
    if (data.length > 1) return reply(409);
    const row = data[0];
    return reply(200, { record: row ? { id: row.id, revision: row.updated_at, summary: row.summary } : null });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply(415);
  const body = await request.json().catch(() => null);
  if (!body || Object.keys(body).sort().join(",") !== "consent,id,requestId,revision,summary" ||
      body.consent !== true || typeof body.id !== "string" || !uuid.test(body.id) ||
      typeof body.requestId !== "string" || !uuid.test(body.requestId) ||
      typeof body.revision !== "string" || !Number.isFinite(Date.parse(body.revision)) ||
      (body.summary !== null && (typeof body.summary !== "string" || !body.summary.trim() || body.summary.length > 600))) {
    return reply(400);
  }
  const { error } = await supabase.rpc("correct_record_summary", {
    target: body.id, revision: body.revision, request_key: body.requestId,
    consent: true, proposed: body.summary,
  });
  if (!error) return reply(200);
  if (error.code === "42501") return reply(403);
  if (["P0001", "23505"].includes(error.code)) return reply(409);
  return reply(error.code.startsWith("22") ? 400 : 503);
}

export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);
