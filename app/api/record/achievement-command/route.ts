import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { isCommand } from "@/lib/playbook-record/reviewed-achievement";

const reply = (status:number, data:object = {}) =>
  Response.json(data,{status, headers:{"Cache-Control":"private, no-store"}});

export async function POST(request:Request) {
  const { user, supabase } = await requireUser();
  if (!user) return reply(401);
  if (request.headers.get("x-record-owner") !== user.id) return reply(403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply(415);
  const body:unknown = await request.json().catch(() => null);
  if (!isCommand(body)) return reply(400);
  try {
    await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true, requireActiveOwner: true });
  } catch { return reply(403); }
  const {data,error} = await supabase.rpc("save_reviewed_achievement", {
    request_key:body.requestId, consent:true, proposed:body.proposed,
  });
  if (error?.code === "42501") return reply(403);
  if (error && ["55000","P0001","23505","22023"].includes(error.code)) return reply(409);
  if (error || !data?.achievementId || !data.recordId || typeof data.created !== "boolean") return reply(503);
  return reply(200,{achievementId:data.achievementId,recordId:data.recordId,created:data.created});
}
