import type { SupabaseClient } from "@supabase/supabase-js";

const PAGE_SIZE = 100;
const unavailable = () => new Error("Course credential records unavailable.");

export type CourseCredentialRecord = {
  id: string;
  credential_name: string | null;
  issued_at: string | null;
};

// Run with the caller's session-bound client, never a privileged client. This reads
// historical issuance only. A row is not a statement of current credential standing.
export async function loadCourseCredentialRecords(
  supabase: SupabaseClient,
  authenticatedOwnerId: string,
): Promise<CourseCredentialRecord[]> {
  if (!authenticatedOwnerId.trim()) throw unavailable();
  const records: CourseCredentialRecord[] = [];
  let cursor = "";
  for (;;) {
    let query = supabase.from("learning_credentials").select("id,credential_name,issued_at")
      .eq("user_id", authenticatedOwnerId).order("id").limit(PAGE_SIZE);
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
      });
    }
    if (data.length < PAGE_SIZE) return records;
  }
}
