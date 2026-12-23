import { NextRequest, NextResponse } from "next/server";
import { getRoleTour, getTourProgress, type GuidedRole } from "@/lib/guided-experience";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { normalizeNavigationRole } from "@/lib/navigation/roleNavigation";
import { getFirstLoginTutorial, reviewedSteps } from "@/lib/tutorial";
import { PLAYBOOK_ROLES, requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";
import { requireUser } from "@/lib/supabase/server";

const GUIDED_ROLE_BY_PLAYBOOK_ROLE: Partial<Record<PlaybookRole, GuidedRole>> = {
  scholar: "scholar",
  "scholar-athlete": "scholar_athlete",
  family: "family",
  educator: "educator",
  mentor: "mentor",
  district: "district",
  "college-admissions": "university",
  employer: "employer",
};

export async function POST(req: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const profile = await supabase
      .from("profiles")
      .select("role,profile_mode")
      .eq("id", user.id)
      .maybeSingle();
    if (profile.error) throw new Error(profile.error.message);
    if (!profile.data) return NextResponse.json({ error: "A durable Playbook profile is required." }, { status: 409 });

    const durableRole = requirePlaybookRole(profile.data.profile_mode ?? profile.data.role);
    const guidedRole = GUIDED_ROLE_BY_PLAYBOOK_ROLE[durableRole];
    if (!guidedRole) {
      return NextResponse.json(
        { error: `Guided experience is not yet registered for ${durableRole}.` },
        { status: 409 }
      );
    }

    const body = await req.json() as Record<string, unknown>;
    if (body.userId != null && String(body.userId) !== user.id) {
      return NextResponse.json({ error: "Tour progress cannot be assigned to another user." }, { status: 403 });
    }
    const requested = new Set(Array.isArray(body.completedStepIds) ? body.completedStepIds : []);
    const completedStepIds = getRoleTour(guidedRole).map(step => step.id).filter(id => requested.has(id));
    const progress = getTourProgress({ role: guidedRole, completedStepIds });
    const table = () => supabase.from("guided_tour_progress");
    const current = await table().select("completed_step_ids,updated_at").eq("user_id", user.id).maybeSingle();
    if (current.error) throw current.error;
    const saved: string[] = current.data?.completed_step_ids ?? [];
    const markers = saved.filter(id => id.startsWith("orientation:v1:"));
    const values = {
      role: guidedRole, completed_step_ids: [...markers, ...completedStepIds],
      skipped: Boolean(body.skipped), updated_at: new Date().toISOString(),
    };
    const write = current.data
      ? table().update(values).eq("user_id", user.id).eq("updated_at", current.data.updated_at)
          .eq("completed_step_ids", JSON.stringify(saved))
      : table().insert({ ...values, user_id: user.id });
    const { data, error } = await write.select("id,user_id,role,completed_step_ids,skipped,updated_at").single();
    if (error) throw new Error(error.message);

    return NextResponse.json({ ok: true, progress, record: { ...data, completed_step_ids: completedStepIds } });
  } catch {
    return NextResponse.json({ error: "Unable to save guided-tour progress." }, { status: 400 });
  }
}

// The dashboard tour shares the existing owner row. Preserve unrelated legacy markers.
async function orientation(request?: NextRequest) {
  const reply = (body: object, status = 200) =>
    NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  const stale = () => reply({ error: "Your account or tour changed. Reload your tour." }, 409);
  try {
    const { supabase, user } = await requireUser();
    if (!user) return reply({ error: "Sign in to view your tour." }, 401);
    const profile = await supabase.from("profiles").select("role,profile_mode,is_active").eq("id", user.id).maybeSingle();
    if (profile.error) throw new Error();
    if (!profile.data?.is_active || isPlatformOperatorRole(profile.data.role)) return stale();
    const role = normalizeNavigationRole(profile.data.profile_mode, profile.data.role);
    if (!role || !Object.hasOwn(PLAYBOOK_ROLES, role)) return stale();
    const table = () => supabase.from("guided_tour_progress");
    const current = await table().select("completed_step_ids,updated_at").eq("user_id", user.id).maybeSingle();
    if (current.error) throw new Error();
    const ids: unknown = current.data?.completed_step_ids ?? [];
    if (!Array.isArray(ids) || !ids.every(id => typeof id === "string")) throw new Error();
    const snapshot = (saved: string[]) => ({
      owner: user.id, role, reviewed: reviewedSteps(role, saved),
    });
    if (!request) return reply(snapshot(ids));
    const body = await request.json();
    if (body?.owner !== user.id || body.role !== role) return stale();
    if (typeof body.checked !== "boolean" || !getFirstLoginTutorial(role).some(step => step.id === body.id)) {
      return reply({ error: "Choose a step in your tour." }, 400);
    }
    const next = ids.filter(id => id !== body.id);
    if (body.checked) next.push(body.id);
    const values = { completed_step_ids: next, updated_at: new Date().toISOString() };
    const write = current.data
      ? table().update(values).eq("user_id", user.id).eq("updated_at", current.data.updated_at)
          .eq("completed_step_ids", JSON.stringify(ids))
      : table().insert({ ...values, user_id: user.id, role: GUIDED_ROLE_BY_PLAYBOOK_ROLE[role] ?? role });
    const result = await write.select("user_id,completed_step_ids").maybeSingle();
    if (result.error || result.data?.user_id !== user.id ||
        JSON.stringify(result.data.completed_step_ids) !== JSON.stringify(next)) return stale();
    return reply(snapshot(next));
  } catch {
    return reply({ error: "We couldn’t confirm your tour progress. Reload to check it." }, 503);
  }
}

export async function GET() { return orientation(); }
export async function PATCH(request: NextRequest) { return orientation(request); }
