import type { SupabaseClient } from "@supabase/supabase-js";

const PAGE_SIZE = 100;
const unavailable = () => new Error("Course credential records unavailable.");

export type CourseCredentialRecord = {
  id: string;
  credential_name: string | null;
  issued_at: string | null;
  course_slug?: string | null;
  evidence?: { completed_modules: number } | null;
  standing: "active" | "withdrawn";
  standing_version: number;
  standing_since: string;
};

// Use the session-bound owner projection, never a privileged client or a direct history lookup.
type ReadOptions = {
  /** Omitting the selector keeps legacy export reads minimal. */
  fields?: "course" | "evidence" | "id";
  courseSlug?: string;
};

export async function loadCourseCredentialRecords(
  supabase: Pick<SupabaseClient, "rpc">,
  authenticatedOwnerId: string,
  options: ReadOptions = {},
): Promise<CourseCredentialRecord[]> {
  if (!authenticatedOwnerId.trim()) throw unavailable();
  if (options.courseSlug !== undefined && !options.courseSlug.trim()) throw unavailable();
  const records: CourseCredentialRecord[] = [];
  let cursor = "";
  for (;;) {
    const { data, error } = await supabase.rpc("read_my_course_credential_standing", {
      p_expected_owner: authenticatedOwnerId,
      p_after: cursor || null,
      p_course: options.courseSlug ?? null,
      p_fields: options.fields ?? "basic",
    });
    if (error || !Array.isArray(data) || data.length > PAGE_SIZE) throw unavailable();
    for (const entry of data as unknown[]) {
      if (!entry || typeof entry !== "object" || !("id" in entry) ||
          typeof entry.id !== "string" || entry.id <= cursor ||
          !("standing" in entry) || (entry.standing !== "active" && entry.standing !== "withdrawn") ||
          !("standing_version" in entry) || typeof entry.standing_version !== "number" ||
          !Number.isSafeInteger(entry.standing_version) || entry.standing_version < 0 ||
          (entry.standing === "withdrawn" && entry.standing_version === 0) ||
          !("standing_since" in entry) || typeof entry.standing_since !== "string" ||
          !Number.isFinite(Date.parse(entry.standing_since))) throw unavailable();
      cursor = entry.id;
      records.push({
        id: cursor,
        standing: entry.standing,
        standing_version: entry.standing_version,
        standing_since: entry.standing_since,
        credential_name: "credential_name" in entry && typeof entry.credential_name === "string" ? entry.credential_name : null,
        issued_at: "issued_at" in entry && typeof entry.issued_at === "string" &&
          Number.isFinite(Date.parse(entry.issued_at)) ? entry.issued_at : null,
        ...(options.fields === "course" || options.fields === "evidence"
          ? { course_slug: "course_slug" in entry && typeof entry.course_slug === "string" ? entry.course_slug : null } : {}),
        ...(options.fields === "evidence" ? { evidence: normalizeEvidence(entry) } : {}),
      });
    }
    if (data.length < PAGE_SIZE) return records;
  }
}

function normalizeEvidence(record: object): { completed_modules: number } | null {
  if (!("completed_modules" in record) || typeof record.completed_modules !== "number" ||
      !Number.isSafeInteger(record.completed_modules) || record.completed_modules <= 0) return null;
  return { completed_modules: record.completed_modules };
}

export function activeCourseCredentials<T extends CourseCredentialRecord>(records: readonly T[]): T[] {
  return records.filter((record) => record.standing === "active");
}

export async function loadSingleCourseCredentialRecord(
  supabase: Pick<SupabaseClient, "rpc">,
  authenticatedOwnerId: string,
  courseSlug: string,
  fields?: ReadOptions["fields"],
): Promise<CourseCredentialRecord | null> {
  const records = await loadCourseCredentialRecords(supabase, authenticatedOwnerId, { courseSlug, fields });
  if (records.length > 1) throw unavailable();
  return records[0] ?? null;
}
