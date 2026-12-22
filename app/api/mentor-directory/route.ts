import { NextRequest, NextResponse } from "next/server";
import { requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";
import { isMentorGoal, isMentorModality } from "@/lib/mentor-directory-fit";
import { requireUser } from "@/lib/supabase/server";

type MentorDirectoryProfile = {
  user_id: string;
  display_name?: string | null;
  role?: string | null;
  organization?: string | null;
  expertise?: string[] | null;
};

const DIRECTORY_ROLES = new Set<PlaybookRole>([
  "mentor",
  "educator",
  "high-school-counselor",
  "coach",
  "college-coach",
  "college-admissions",
  "brand-partner",
  "employer",
  "district",
  "other",
]);

export async function GET(req: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const q = req.nextUrl.searchParams.get("q")?.toLowerCase() || "";
    const role = req.nextUrl.searchParams.get("role") || "";
    const { data: ownProfile, error: ownProfileError } = await supabase
      .from("support_directory_profiles")
      .select("id,mentor_availability,mentor_goals,mentor_modalities")
      .eq("user_id", user.id)
      .eq("searchable", true)
      .maybeSingle();
    if (ownProfileError) throw new Error(ownProfileError.message);

    let query = supabase
      .from("support_directory_profiles")
      .select("id,user_id,role,display_name,organization,expertise,searchable,created_at,mentor_availability,mentor_goals,mentor_modalities")
      .eq("searchable", true)
      .or("mentor_availability.is.null,mentor_availability.eq.open")
      .order("display_name");
    if (role) query = query.eq("role", role);

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const filtered = ((data || []) as MentorDirectoryProfile[]).filter((person) => {
      if (!q) return true;
      return [person.display_name, person.role, person.organization, ...(person.expertise || [])]
        .join(" ").toLowerCase().includes(q);
    });

    const current = new Set<string>();
    const withdrawn = new Set<string>();
    const blocked = new Set<string>();
    const pageSize = 200;
    for (let offset = 0; ; offset += pageSize) {
      const { data: relationships, error: relationshipError } = await supabase
        .from("support_relationships")
        .select("supporter_id,status,ended_at")
        .eq("scholar_id", user.id)
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (relationshipError) throw new Error("Unable to check current support relationships.");

      for (const relationship of relationships ?? []) {
        if (!relationship.supporter_id) continue;
        if (relationship.status === "blocked") blocked.add(relationship.supporter_id);
        else if (relationship.status === "active" && !relationship.ended_at) current.add(relationship.supporter_id);
        else withdrawn.add(relationship.supporter_id);
      }
      if ((relationships?.length ?? 0) < pageSize) break;
    }

    const mentors = filtered
      .filter(({ user_id }) => !blocked.has(user_id) && (!withdrawn.has(user_id) || current.has(user_id)))
      .map((person) => ({ ...person, trustedSupporter: current.has(person.user_id) }))
      .sort((a, b) => Number(b.trustedSupporter) - Number(a.trustedSupporter));
    return NextResponse.json({ mentors, ownProfile }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to load support directory." }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const { supabase, user } = await requireUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (body?.fit !== undefined) {
    const goals = body.fit?.goals;
    const modalities = body.fit?.modalities;
    if (!Array.isArray(goals) || !goals.every(isMentorGoal) ||
        !Array.isArray(modalities) || !modalities.every(isMentorModality)) {
      return NextResponse.json({ error: "Choose valid mentoring goals and modalities." }, { status: 400 });
    }
    const { data: updated, error } = await supabase.rpc("set_mentor_directory_fit", {
      goals: [...new Set(goals)],
      modalities: [...new Set(modalities)],
    });
    if (error) return NextResponse.json({ error: "Unable to save mentoring fit." }, { status: 500 });
    if (!updated) return NextResponse.json({ error: "A searchable directory profile is required." }, { status: 403 });
    return NextResponse.json({ ok: true });
  }

  const availability = body?.availability;
  if (availability !== null && availability !== "open" && availability !== "at_capacity") {
    return NextResponse.json({ error: "Choose a valid availability status." }, { status: 400 });
  }

  const { data: updated, error } = await supabase.rpc("set_mentor_directory_availability", { availability });
  if (error) return NextResponse.json({ error: "Unable to save availability." }, { status: 500 });
  if (!updated) return NextResponse.json({ error: "A searchable directory profile is required." }, { status: 403 });
  return NextResponse.json({ availability });
}

export async function POST(req: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const profile = await supabase
      .from("profiles")
      .select("role,profile_mode,onboarding_completed,full_name")
      .eq("id", user.id)
      .maybeSingle();
    if (profile.error) throw new Error(profile.error.message);
    if (!profile.data) return NextResponse.json({ error: "A durable Playbook profile is required." }, { status: 409 });

    const durableRole = requirePlaybookRole(profile.data.profile_mode ?? profile.data.role);
    if (!DIRECTORY_ROLES.has(durableRole)) {
      return NextResponse.json({ error: "This role is not eligible for the support directory." }, { status: 403 });
    }
    if (!profile.data.onboarding_completed) {
      return NextResponse.json({ error: "Complete role-specific onboarding before saving directory evidence." }, { status: 409 });
    }

    const body = await req.json() as Record<string, unknown>;
    if (body.userId != null && String(body.userId) !== user.id) {
      return NextResponse.json({ error: "Directory ownership cannot be assigned to another user." }, { status: 403 });
    }
    if (body.role != null && requirePlaybookRole(String(body.role)) !== durableRole) {
      return NextResponse.json({ error: "Directory role must match the durable Playbook role." }, { status: 403 });
    }

    const expertise = Array.isArray(body.expertise)
      ? body.expertise.slice(0, 20).map(value => String(value).trim()).filter(Boolean)
      : [];

    const { data, error } = await supabase
      .from("support_directory_profiles")
      .upsert({
        user_id: user.id,
        role: durableRole,
        display_name: String(body.displayName ?? profile.data.full_name ?? "Playbook Supporter").trim(),
        organization: body.organization ? String(body.organization).trim() : null,
        expertise,
        // Search publication is an authority-bearing action. Saving evidence does
        // not make the profile discoverable until a governed publication path exists.
        searchable: false,
      }, { onConflict: "user_id" })
      .select("id,user_id,role,display_name,organization,expertise,searchable,created_at")
      .single();
    if (error) throw new Error(error.message);

    return NextResponse.json({
      ok: true,
      profile: data,
      publicationState: "governed_publication_required",
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to save support directory evidence." }, { status: 400 });
  }
}
