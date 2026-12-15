import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { hasJourneyConfiguration } from "@/lib/pbos/activation-config";
import { requireUser } from "@/lib/supabase/server";

const reply = (status: number, data: object = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const { supabase, user } = await requireUser();
  if (!user) return reply(401);
  const params = new URL(request.url).searchParams;
  if (params.size && (params.size !== 1 || params.get("scholarId") !== user.id)) return reply(403);
  const allowed = () => requireLearnerAuthority(supabase, user.id, { requireOnboarding: true }).catch(() => null);
  if (!await allowed()) return reply(403);
  try {
    const count = { count: "exact", head: true } as const;
    const active = () => supabase.from("support_relationships").select("id", count)
      .eq("scholar_id", user.id).eq("status", "active").is("ended_at", null);
    const [relationships, invitations, helpers] = await Promise.all([
      active(),
      supabase.from("support_invitations").select("id", count)
        .eq("scholar_id", user.id).eq("status", "pending"),
      active().contains("permissions", JSON.stringify(["support_tasks"])),
    ]);
    if (!await allowed()) return reply(403);
    if ([relationships, invitations, helpers].some(r => r.error || r.count === null) ||
        (helpers.count ?? 0) > (relationships.count ?? 0)) return reply(503);
    return reply(200, { version: 1, active: relationships.count, pending: invitations.count, helpers: helpers.count,
      requestsAvailable: (helpers.count ?? 0) > 0 && hasJourneyConfiguration("PBOS_SUPPORT_REQUEST_APPROVAL_ID") });
  } catch { return reply(503); }
}
