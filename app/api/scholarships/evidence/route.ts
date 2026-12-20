import { activeCourseCredentials, loadCourseCredentialRecords } from "@/lib/scholar/course-credential-records";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { projectScholarshipEvidence } from "@/lib/scholar/scholarship-evidence";
import { requireUser } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const unavailable = (status: number) =>
  Response.json({ error: "Scholarship evidence is unavailable." }, { status, headers });

export async function GET(request: Request) {
  if (new URL(request.url).search) return unavailable(400);
  const { user, supabase } = await requireUser();
  if (!user) return unavailable(401);
  const owner = user.id;
  if (request.headers.get("x-record-owner") !== owner) return unavailable(403);
  const allowed = () => requireLearnerAuthority(supabase, owner, { requireOnboarding: true }).catch(() => null);
  if (!await allowed()) return unavailable(403);

  async function readRows(table: string, fields: string, ownerColumn: "user_id" | "student_id") {
    const rows: Record<string, unknown>[] = [];
    let after = "";
    for (;;) {
      let query = supabase.from(table).select(fields).eq(ownerColumn, owner).order("id").limit(100);
      if (after) query = query.gt("id", after);
      const { data, error } = await query;
      if (error || !data) throw new Error("Evidence source unavailable.");
      const batch = data as unknown as Record<string, unknown>[];
      for (const row of batch) {
        if (typeof row.id !== "string" || row.id <= after) throw new Error("Invalid evidence ID.");
        after = row.id;
        rows.push(row);
      }
      if (batch.length < 100) return rows;
    }
  }

  try {
    const [profile, credentials, badges, activities] = await Promise.all([
      supabase.from("profiles").select("grade,weighted_gpa,gpa,unweighted_gpa").eq("id", owner).maybeSingle(),
      loadCourseCredentialRecords(supabase, owner, { fields: "course" }),
      readRows("achievement_badges", "id,badge_name,source_type,source_id", "user_id"),
      readRows("student_activities", "id,activity_name,activity_type", "student_id"),
    ]);
    if (profile.error || !profile.data) return unavailable(503);

    const current = await supabase.auth.getUser();
    if (current.error || current.data.user?.id !== owner || !await allowed()) return unavailable(403);
    const activeCredentials = activeCourseCredentials(credentials);
    const activeCourses = new Set(activeCredentials.map(row => row.course_slug).filter(Boolean));
    const currentBadges = badges.filter(badge => badge.source_type !== "course" ||
      (typeof badge.source_id === "string" && activeCourses.has(badge.source_id)));
    return Response.json(projectScholarshipEvidence(profile.data, activeCredentials, currentBadges, activities), { headers });
  } catch {
    return unavailable(503);
  }
}
