import "server-only";

type Row = Readonly<{ result: unknown }>;
type Query = (sql: string, args: readonly (string | number | null)[]) => Promise<{ rows: readonly Row[] }>;
type ModuleMetadata = Readonly<{ key: string; title: string; required: boolean }>;
type Publication = Readonly<{ courseSlug: string; revision: string; sequence: number }> & (
  | Readonly<{ action: "published"; title: string; modules: readonly (ModuleMetadata & { contentDigest: string })[] }>
  | Readonly<{ action: "withdrawn" }>
);
type PublicationResult = "recorded" | "replayed" | "conflict" | "out-of-order" | "unavailable";
type VerifiedReadScope = Readonly<{
  courseSlug: string;
  revision: string;
  enrollment: "active" | "inactive" | "unknown";
}>;
type ReaderBinding = Readonly<{
  authorize: (scope: Pick<VerifiedReadScope, "courseSlug" | "revision">) => Promise<VerifiedReadScope | null>;
  queryInSameTransaction: Query;
}>;
type PublisherBinding = Readonly<{
  approvedEvent: (request: Readonly<{ courseSlug: string; sequence: number }>) => Promise<Publication | null>;
  queryInSameTransaction: Query;
}>;

const safeId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const safeSequence = (sequence: number) => Number.isSafeInteger(sequence) && sequence > 0;
const object = (item: unknown): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item);

const writeSql = `select course_survey_private.write_course_publication(
  $1::text,$2::text,$3::bigint,$4::text,$5::text,$6::jsonb
) as result`;
const lessonDigestSql = "select course_survey_private.read_current_course_lesson_digest($1::text,$2::text,$3::text) as result";
const readSql = "select course_survey_private.read_current_course_manifest($1::text,$2::text) as result";

/** Server-publisher port. Sourcing an approved publication command is a separate trusted capability. */
export function createCourseRevisionPublisher(binding: PublisherBinding | null = null) {
  return async (courseSlug: string, sequence: number): Promise<PublicationResult> => {
    if (!binding || !safeId(courseSlug) || !safeSequence(sequence)) return "unavailable";
    try {
      const event = await binding.approvedEvent({ courseSlug, sequence });
      if (!event || event.courseSlug !== courseSlug || event.sequence !== sequence
        || !safeId(event.revision) || (event.action !== "published" && event.action !== "withdrawn")) return "unavailable";
      const title = event.action === "published" ? event.title : null;
      const modules = event.action === "published" ? JSON.stringify(event.modules) : null;
      const { rows } = await binding.queryInSameTransaction(writeSql, [
        event.courseSlug, event.revision, event.sequence, event.action, title, modules,
      ]);
      const outcome = rows[0]?.result;
      return rows.length === 1 && (outcome === "recorded" || outcome === "replayed"
        || outcome === "conflict" || outcome === "out-of-order") ? outcome : "unavailable";
    } catch { return "unavailable"; }
  };
}

/** Separate trusted learner metadata reader. It deliberately cannot publish or establish completion. */
export function createPinnedCourseManifestReader(binding: ReaderBinding | null = null) {
  return async (courseSlug: string, revision: string) => {
    if (!binding || !safeId(courseSlug) || !safeId(revision)) return null;
    try {
      const scope = await binding.authorize({ courseSlug, revision });
      if (!scope || scope.enrollment !== "active" || scope.courseSlug !== courseSlug || scope.revision !== revision) return null;
      const { rows } = await binding.queryInSameTransaction(readSql, [courseSlug, revision]);
      const result = rows[0]?.result;
      if (rows.length !== 1 || !object(result) || result.courseSlug !== courseSlug || result.revision !== revision
        || typeof result.title !== "string" || typeof result.digest !== "string" || !/^[a-f0-9]{64}$/.test(result.digest)
        || !Array.isArray(result.modules) || result.modules.length === 0 || result.modules.length > 500) return null;
      const lessons: ModuleMetadata[] = [];
      const keys = new Set<string>();
      for (const lesson of result.modules) {
        if (!object(lesson) || !safeId(lesson.key) || keys.has(lesson.key)
          || typeof lesson.title !== "string" || typeof lesson.required !== "boolean") return null;
        keys.add(lesson.key);
        lessons.push({ key: lesson.key, title: lesson.title, required: lesson.required });
      }
      if (!lessons.some(lesson => lesson.required)) return null;
      return {
        metadata: { courseSlug, revision, title: result.title, lessons: lessons.map(({ key, title }) => ({ key, title })) },
        completionManifest: {
          courseSlug, revision, status: "published" as const, digest: result.digest,
          modules: lessons.map(({ key, required }) => ({ key, required })),
        },
      };
    } catch { return null; }
  };
}

/** Trusted content delivery obtains the digest here; never include it in learner metadata. */
export function createPinnedCourseLessonDigestReader(binding: ReaderBinding | null = null) {
  return async (courseSlug: string, revision: string, lessonKey: string): Promise<string | null> => {
    if (!binding || !safeId(courseSlug) || !safeId(revision) || !safeId(lessonKey)) return null;
    try {
      const scope = await binding.authorize({ courseSlug, revision });
      if (!scope || scope.enrollment !== "active" || scope.courseSlug !== courseSlug || scope.revision !== revision) return null;
      const { rows } = await binding.queryInSameTransaction(lessonDigestSql, [courseSlug, revision, lessonKey]);
      const digest = rows[0]?.result;
      return rows.length === 1 && typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest) ? digest : null;
    } catch { return null; }
  };
}
