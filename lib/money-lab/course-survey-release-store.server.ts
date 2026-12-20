import "server-only";

import type { createCourseSurveyApplication } from "./course-survey-application.server";

type AppBinding = NonNullable<Parameters<typeof createCourseSurveyApplication>[0]>;
type Provider = AppBinding["coveredReleases"];
type Query = Parameters<Provider>[0];
type Scope = Parameters<Provider>[1];
type Release = Awaited<ReturnType<Provider>>[number];
type Mapping = Release["mappings"][number];
type Audience = "grade-school" | "transition-age" | "adult" | "retirement";
type PrivateMapping = Mapping & Readonly<{ audience: Audience }>;
type Snapshot = Readonly<{ catalogRevision: string; publishedCount: number; mappings: readonly PrivateMapping[] }>;
type Event = Readonly<{ sequence: number; releaseId: string }> & (
  | Readonly<{ action: "published"; coverage: Release["preflight"]; mappings: readonly PrivateMapping[] }>
  | Readonly<{ action: "withdrawn" }>
);

const audienceKeys: readonly Audience[] = ["grade-school", "transition-age", "adult", "retirement"];
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (o: Record<string, unknown>, expected: string[]) =>
  Object.keys(o).length === expected.length && expected.every(k => Object.hasOwn(o, k));
function ref(v: unknown) {
  return record(v) && keys(v, ["id", "version"]) && id(v.id) && count(v.version)
    && v.version <= 2147483647 ? { id: v.id, version: v.version } : null;
}
function snapshot(v: unknown): Snapshot | null {
  if (!record(v) || !keys(v, ["catalogRevision", "publishedCount", "mappings"])
    || !id(v.catalogRevision) || !count(v.publishedCount) || v.publishedCount > 500
    || !Array.isArray(v.mappings) || v.mappings.length !== v.publishedCount) return null;
  const mappings: PrivateMapping[] = [];
  const seen = new Set<string>();
  for (const m of v.mappings as unknown[]) {
    if (!record(m) || !keys(m, ["courseSlug", "revision", "audience", "before", "after"])
      || !id(m.courseSlug) || !id(m.revision) || seen.has(m.courseSlug)
      || !audienceKeys.includes(m.audience as Audience)) return null;
    const before = ref(m.before);
    const after = ref(m.after);
    if (!before || !after || before.id === after.id) return null;
    mappings.push({ courseSlug: m.courseSlug, revision: m.revision, audience: m.audience as Audience, before, after });
    seen.add(m.courseSlug);
  }
  return { catalogRevision: v.catalogRevision, publishedCount: v.publishedCount, mappings };
}

/** A publisher capability must supply the actual independently approved event and preflight. */
export function createCourseSurveyReleasePublisher(binding: Readonly<{
  approved: (sequence: number) => Promise<Event | null>;
  transaction: <T>(run: (query: Query) => Promise<T>) => Promise<T>;
}> | null = null) {
  return async (sequence: number) => {
    if (!binding || !count(sequence)) return "unavailable";
    try {
      const event = await binding.approved(sequence);
      if (!event || event.sequence !== sequence || !id(event.releaseId)) return "unavailable";
      let value: Snapshot | null = null;
      if (event.action === "published") {
        if (event.coverage.ok !== true || event.coverage.issues.length) return "unavailable";
        value = snapshot({
          catalogRevision: event.coverage.revision,
          publishedCount: event.coverage.publishedCount,
          mappings: event.mappings,
        });
        if (!value) return "unavailable";
      } else if (event.action !== "withdrawn") return "unavailable";
      const { rows } = await binding.transaction(query =>
        query("select course_survey_private.write_survey_release($1::bigint,$2::text,$3::text,$4::jsonb) as result",
          [sequence, event.releaseId, event.action, value ? JSON.stringify(value) : null]));
      const result = rows[0]?.result;
      return rows.length === 1 && (result === "recorded" || result === "replayed" || result === "conflict"
        || result === "out-of-order") ? result : "unavailable";
    } catch { return "unavailable"; }
  };
}

/** Connects #510 to durable records only after its trusted enrollment/revision scope is available. */
export function createPrivateCourseSurveyReleaseProvider(binding: Readonly<{
  verifiedAudience: (query: Query, scope: Scope) => Promise<Audience | null>;
}> | null = null): Provider {
  return async (query, scope) => {
    if (!binding || !id(scope.courseSlug) || !id(scope.revision)) return [];
    try {
      const audience = await binding.verifiedAudience(query, scope);
      if (!audience || !audienceKeys.includes(audience)) return [];
      const { rows } = await query(
        "select course_survey_private.read_survey_release($1::text,$2::text,$3::text) as result",
        [scope.courseSlug, scope.revision, audience]);
      const data = rows[0]?.result;
      if (rows.length !== 1 || !record(data) || !keys(data, ["releaseId", "snapshot"]) || !id(data.releaseId)) return [];
      const current = snapshot(data.snapshot);
      if (!current?.mappings.some(m => m.courseSlug === scope.courseSlug && m.revision === scope.revision
        && m.audience === audience)) return [];
      return [{ releaseId: data.releaseId, catalogRevision: current.catalogRevision, preflight: {
        ok: true, revision: current.catalogRevision, publishedCount: current.publishedCount, issues: [],
      }, mappings: current.mappings.map(({ courseSlug, revision, before, after }) => ({ courseSlug, revision, before, after })) }];
    } catch { return []; }
  };
}
