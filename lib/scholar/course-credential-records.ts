import type { SupabaseClient } from "@supabase/supabase-js";

const PAGE_SIZE = 100;
const unavailable = () => new Error("Course credential records unavailable.");

export type CourseCredentialRecord = {
  id: string;
  credential_name: string | null;
  issued_at: string | null;
  course_slug?: string | null;
  evidence?: Record<string, unknown> | null;
};

// Run with the caller's session-bound client, never a privileged client. This reads
// historical issuance only. A row is not a statement of current credential standing.
type ReadOptions = {
  /** Omitting the selector keeps legacy export reads minimal. */
  fields?: "course" | "evidence" | "id";
  courseSlug?: string;
};

export async function loadCourseCredentialRecords(
  supabase: Pick<SupabaseClient, "from">,
  authenticatedOwnerId: string,
  options: ReadOptions = {},
): Promise<CourseCredentialRecord[]> {
  if (!authenticatedOwnerId.trim()) throw unavailable();
  if (options.courseSlug !== undefined && !options.courseSlug.trim()) throw unavailable();
  const selection = options.fields === "id" ? "id" :
    "id,credential_name,issued_at" +
    (options.fields ? ",course_slug" : "") +
    (options.fields === "evidence" ? ",evidence" : "");
  const records: CourseCredentialRecord[] = [];
  let cursor = "";
  for (;;) {
    let query = supabase.from("learning_credentials").select(selection)
      .eq("user_id", authenticatedOwnerId).order("id").limit(PAGE_SIZE);
    if (options.courseSlug !== undefined) query = query.eq("course_slug", options.courseSlug);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error || !Array.isArray(data) || data.length > PAGE_SIZE) throw unavailable();
    for (const entry of data as unknown[]) {
      if (!entry || typeof entry !== "object" || !("id" in entry) ||
          typeof entry.id !== "string" || entry.id <= cursor) throw unavailable();
      cursor = entry.id;
      records.push({
        id: cursor,
        credential_name: "credential_name" in entry && typeof entry.credential_name === "string" ? entry.credential_name : null,
        issued_at: "issued_at" in entry && typeof entry.issued_at === "string" ? entry.issued_at : null,
        ...(options.fields === "course" || options.fields === "evidence"
          ? { course_slug: "course_slug" in entry && typeof entry.course_slug === "string" ? entry.course_slug : null } : {}),
        ...(options.fields === "evidence" ? { evidence: normalizeEvidence(entry) } : {}),
      });
    }
    if (data.length < PAGE_SIZE) return records;
  }
}

function normalizeEvidence(record: object): Record<string, unknown> | null {
  if (!("evidence" in record) || !record.evidence || typeof record.evidence !== "object" ||
      Array.isArray(record.evidence)) return null;
  return record.evidence as Record<string, unknown>;
}

export async function loadSingleCourseCredentialRecord(
  supabase: Pick<SupabaseClient, "from">,
  authenticatedOwnerId: string,
  courseSlug: string,
  fields?: ReadOptions["fields"],
): Promise<CourseCredentialRecord | null> {
  const records = await loadCourseCredentialRecords(supabase, authenticatedOwnerId, { courseSlug, fields });
  if (records.length > 1) throw unavailable();
  return records[0] ?? null;
}
