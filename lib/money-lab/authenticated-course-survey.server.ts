import "server-only";

import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { requireUser } from "@/lib/supabase/server";
import { createPostgresCourseSurveyWriter } from "./course-survey-postgres.server";

type SurveyRef = Readonly<{ id: string; version: number }>;
type Response = "accepted" | "replayed" | "conflict" | "invalid" | "unavailable";
type Query = Parameters<typeof createPostgresCourseSurveyWriter>[1];
type Snapshot = Readonly<{
  learnerId: string;
  courseSlug: string;
  publishedRevision: string;
  enrollment: "active" | "inactive" | "unknown";
  mapping: { revision: string; before: SurveyRef; after: SurveyRef };
  timing: {
    revision: string;
    state: "verified-before-first-content" | "started" | "verified-completed" | "unknown";
  };
  approvedCoursePairing?: true;
}>;
type Binding = Readonly<{
  fingerprintKey: Uint8Array;
  validateAnswers: Parameters<typeof createPostgresCourseSurveyWriter>[0]["validateAnswers"];
  /** Trusted backend only. Check and serialize the same verified enrollment/revision
   * and content-entry/completion state with receipt writing; no UI-supplied facts. */
  withLockedSnapshot: (
    target: Readonly<{ learnerId: string; courseSlug: string }>,
    write: (snapshot: Snapshot, queryInSameTransaction: Query) => Promise<Response>,
  ) => Promise<Response>;
}>;

function readRequest(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(body))) return null;
  const fields = body as Record<string, unknown>;
  if (!Object.hasOwn(fields, "phase") || !Object.hasOwn(fields, "disposition")) return null;
  const { phase, disposition } = fields;
  if (phase !== "before" && phase !== "after") return null;
  if (disposition === "skipped" && Object.keys(fields).length === 2) {
    return { phase, disposition } as const;
  }
  if (disposition === "submitted" && Object.keys(fields).length === 3
    && Object.hasOwn(fields, "answers")) return { phase, disposition, answers: fields.answers } as const;
  return null;
}

/** No production binding or route. Omit the binding to keep the entire intake dormant. */
export function createAuthenticatedCourseSurveySubmission(binding: Binding | null = null) {
  return async (courseSlug: string, body: unknown): Promise<Response> => {
    if (!binding) return "unavailable";
    try {
      const request = readRequest(body);
      if (!request || !/^[a-zA-Z0-9_-]{1,128}$/.test(courseSlug)) return "invalid";
      const { supabase, user } = await requireUser();
      if (!user || user.is_anonymous === true) return "unavailable";
      await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true });

      return await binding.withLockedSnapshot({ learnerId: user.id, courseSlug }, async (snapshot, query) => {
        if (snapshot.learnerId !== user.id || snapshot.courseSlug !== courseSlug
          || snapshot.enrollment !== "active" || !snapshot.publishedRevision
          || snapshot.mapping.revision !== snapshot.publishedRevision
          || snapshot.timing.revision !== snapshot.publishedRevision) return "unavailable";

        const before = request.phase === "before";
        if (before ? snapshot.timing.state === "unknown"
          : snapshot.timing.state !== "verified-completed") return "unavailable";
        const replayOnly = before && snapshot.timing.state !== "verified-before-first-content";

        const survey = before ? snapshot.mapping.before : snapshot.mapping.after;
        const writer = createPostgresCourseSurveyWriter({
          fingerprintKey: binding.fingerprintKey,
          validateAnswers: binding.validateAnswers,
          authorize: async () => ({
            participantKey: user.id, courseSlug, revision: snapshot.publishedRevision,
            phase: request.phase, survey,
            allowCoursePairing: snapshot.approvedCoursePairing,
            access: replayOnly ? "replay-only" : undefined,
          }),
        }, query);
        return writer({ ...request, courseSlug, revision: snapshot.publishedRevision, survey });
      });
    } catch {
      return "unavailable";
    }
  };
}
