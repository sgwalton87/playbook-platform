import "server-only";

import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { requireUser } from "@/lib/supabase/server";

type EntrySnapshot = Readonly<{
  learnerId: string;
  enrollment: "active" | "inactive" | "unknown";
  status: "published" | "unpublished";
  courseSlug: string;
  revision: string;
  title: string;
  lessons: readonly Readonly<{ key: string; title: string }>[];
}>;
type EntryResult =
  | { kind: "unavailable" | "stale-revision" }
  | { kind: "metadata"; courseSlug: string; revision: string; title: string;
      lessons: readonly Readonly<{ key: string; title: string }>[] }
  | { kind: "lesson"; courseSlug: string; revision: string; lessonKey: string; content: string };

type Transaction = Readonly<{
  readLesson: (lessonKey: string) => Promise<{
    revision: string; lessonKey: string; content: string;
  } | null>;
  /** Idempotently records first content delivery for the authenticated learner and pinned revision. */
  recordFirstContentIntent: () => Promise<boolean>;
}>;
type StagedEntryBinding = Readonly<{
  /** Use the SAME learner/course/revision lock as survey.withLockedSnapshot.
   * Resolve only after the callback's transaction commits. Scope comes from the authenticated
   * learner and authoritative enrollment/revision, not from caller-supplied timing. */
  withLockedEntry: (
    target: Readonly<{ learnerId: string; courseSlug: string }>,
    run: (snapshot: EntrySnapshot, transaction: Transaction) => Promise<EntryResult>,
  ) => Promise<EntryResult>;
}>;

const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

/** Internal staging-only seam. No default binding, persisted provider, or route. */
export function createStagedCourseEntry(binding: StagedEntryBinding | null = null) {
  return async (
    courseSlug: string,
    request: { kind: "metadata" } | { kind: "lesson"; lessonKey: string; expectedRevision: string },
  ): Promise<EntryResult> => {
    if (!binding || !validId(courseSlug)) return { kind: "unavailable" };
    try {
      const { supabase, user } = await requireUser();
      if (!user || user.is_anonymous === true) return { kind: "unavailable" };
      await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true });
      return await binding.withLockedEntry({ learnerId: user.id, courseSlug }, async (snapshot, transaction) => {
        if (snapshot.learnerId !== user.id || snapshot.courseSlug !== courseSlug
          || snapshot.enrollment !== "active" || snapshot.status !== "published"
          || !validId(snapshot.revision)) return { kind: "unavailable" };
        if (request.kind === "metadata") {
          return {
            kind: "metadata", courseSlug, revision: snapshot.revision, title: snapshot.title,
            lessons: snapshot.lessons.map(({ key, title }) => ({ key, title })),
          };
        }
        if (request.kind !== "lesson" || !validId(request.lessonKey) || !validId(request.expectedRevision)) {
          return { kind: "unavailable" };
        }
        if (request.expectedRevision !== snapshot.revision) return { kind: "stale-revision" };
        if (!snapshot.lessons.some(lesson => lesson.key === request.lessonKey)) return { kind: "unavailable" };
        const lesson = await transaction.readLesson(request.lessonKey);
        if (!lesson || lesson.revision !== snapshot.revision || lesson.lessonKey !== request.lessonKey
          || typeof lesson.content !== "string") return { kind: "unavailable" };
        if (!await transaction.recordFirstContentIntent()) return { kind: "unavailable" };
        return {
          kind: "lesson", courseSlug, revision: snapshot.revision, lessonKey: lesson.lessonKey,
          content: lesson.content,
        };
      });
    } catch {
      return { kind: "unavailable" };
    }
  };
}
