import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { SPORT_CONFIG } from "@/lib/onboarding/sports";
import { requireUser } from "@/lib/supabase/server";

const reply = (status: number, data: object = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const { user, supabase } = await requireUser();
  if (!user) return reply(401);
  if (request.headers.get("x-record-owner") !== user.id) return reply(403);
  const allowed = () => requireLearnerAuthority(supabase, user.id, {
    requireOnboarding: true, requireActiveOwner: true,
  }).catch(() => null);
  const pathway = await allowed();
  if (!pathway) return reply(403);

  const fields = new URL(request.url).searchParams.getAll("field");
  if (fields.some(field => field !== "sport" && field !== "position")) return reply(400);

  const profile = await supabase.from("profiles").select("sport,position").eq("id", user.id).maybeSingle();
  if (profile.error || !profile.data) return reply(503);

  // Only the controlled labels are eligible. Custom positions, event names and
  // weight classes are outside the approved sport and position fields.
  const { sport, position } = profile.data;
  const config = typeof sport === "string" && Object.hasOwn(SPORT_CONFIG, sport) && sport !== "Other"
    ? SPORT_CONFIG[sport]
    : undefined;

  if (await allowed() !== pathway) return reply(403);

  return reply(200, {
    ...(fields.includes("sport") && config ? { sport } : {}),
    ...(fields.includes("position") && config?.label === "Position" &&
      typeof position === "string" && config.options.includes(position) ? { position } : {}),
  });
}
