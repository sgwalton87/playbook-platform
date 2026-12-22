// Only source keys and ordering may be restored. Never trust browser text or verification.
export type Entry = {
  key: string;
  title: string;
  date: string;
  courseSlug?: string;
  origin: "Saved achievement" | "Playbook Learning";
};
type Source = {courseSlug?: unknown; sourceId?: unknown; title?: unknown; name?: unknown; issuedAt?: unknown; savedAt?: unknown};
type Snapshot = {version?: unknown; achievements?: Source[]; credentials?: Source[]};

export function evidenceRows(data: Snapshot): Entry[] {
  if (data.version !== 1 || !Array.isArray(data.achievements) || !Array.isArray(data.credentials))
    throw new Error("Unexpected Record format");
  const rows: Entry[] = [];
  const seen = new Set<string>();
  for (const type of ["achievements", "credentials"] as const) {
    for (const row of data[type]!) {
      const course = type === "credentials";
      const title = course ? row.name : row.title;
      const raw = course ? row.issuedAt : row.savedAt;
      const date = typeof raw === "string" && Number.isFinite(Date.parse(raw))
        ? new Date(raw).toISOString().slice(0,10) : "";
      if (typeof row.sourceId !== "string" || !row.sourceId.trim() ||
          typeof title !== "string" || !title.trim() || (course && !date)) continue;
      const key = type + "/" + row.sourceId;
      if (seen.has(key)) throw new Error("Ambiguous Record source");
      seen.add(key);
      rows.push({key, title:title.replace(/\s+/g," ").trim(), date,
        courseSlug:course && typeof row.courseSlug==="string" ? row.courseSlug.trim() || undefined : undefined,
        origin:course ? "Playbook Learning" : "Saved achievement"});
    }
  }
  return rows;
}

export function restoreOrder(rows: Entry[], keys: unknown): string[] {
  const available = new Set(rows.map(row => row.key));
  if (!Array.isArray(keys)) return [];
  return keys.filter((key): key is string => typeof key === "string" && available.delete(key));
}

export function draftLine(row: Entry) {
  if (row.origin === "Playbook Learning")
    return "Completed “" + row.title + "” · Playbook Learning · Issued " + row.date;
  return "My achievement · " + row.title;
}

// Only offer wording for dated, current course evidence. No inferred results or statistics.
export function proposal(row: Entry) {
  if (row.origin !== "Playbook Learning" || /[\p{N}%$€£]/u.test(row.title)) return null;
  return "I completed “" + row.title + "” through Playbook Learning on " + row.date + ".";
}
