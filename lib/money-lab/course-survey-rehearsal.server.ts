import "server-only";

import { createHash } from "node:crypto";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { requireUser } from "@/lib/supabase/server";
import { deriveCourseSurveySlot } from "./course-survey-writer.server";
import { createAuthenticatedCourseSurveySubmission } from "./authenticated-course-survey.server";
import { createCourseRevisionPublisher, createPinnedCourseLessonDigestReader, createPinnedCourseManifestReader } from "./course-publication-manifest.server";
import { createCourseSurveyExactCompletionProof } from "./course-survey-exact-completion.server";
import { createCourseSurveyFirstContentCoordinator } from "./course-survey-first-content.server";
import { createCourseModuleEvidenceRecorder, createCourseRequiredModuleEvidenceReader } from "./course-survey-module-evidence.server";
import { createStagedCourseEntry } from "./staged-course-entry.server";

type Query = (sql: string, args: readonly (string | number | null)[]) => Promise<{
  rows: readonly Readonly<Record<string, unknown>>[];
}>;
type Enrollment = Readonly<{
  participantKey: string;
  enrollmentId: string;
  courseSlug: string;
  revision: string;
  status: "active" | "inactive" | "unknown";
  entryCoverage: "verified-since-enrollment" | "unknown";
}>;
type Target = Readonly<{ learnerId: string; courseSlug: string }>;
type ApprovedPublication = NonNullable<Awaited<ReturnType<
  NonNullable<Parameters<typeof createCourseRevisionPublisher>[0]>["approvedEvent"]
>>>;
type VerifiedModuleEvent = NonNullable<Awaited<ReturnType<
  NonNullable<Parameters<typeof createCourseModuleEvidenceRecorder>[0]>["verifiedEvent"]
>>>;
type SurveyRef = Readonly<{ id: string; version: number }>;
type SurveyMapping = Readonly<{ revision: string; before: SurveyRef; after: SurveyRef }>;

type RehearsalBinding = Readonly<{
  fingerprintKey: Uint8Array;
  /** The trusted executor must resolve only after commit and roll back on rejection. */
  transaction: <T>(run: (query: Query) => Promise<T>) => Promise<T>;
  currentEnrollment: (query: Query, target: Target) => Promise<Enrollment | null>;
  surveyMapping: (query: Query, scope: Enrollment) => Promise<SurveyMapping | null>;
  approvedPublication: (query: Query, selection: { courseSlug: string; sequence: number }) => Promise<ApprovedPublication | null>;
  verifiedModuleEvent: (query: Query, sourceEventId: string) => Promise<VerifiedModuleEvent | null>;
  readLesson: (query: Query, scope: Enrollment, lessonKey: string) => Promise<{
    revision: string; lessonKey: string; content: string;
  } | null>;
  validateAnswers: (survey: SurveyRef, answers: Readonly<Record<string, string>>) => boolean;
}>;

const matchEnrollment = (scope: Enrollment | null, target: Target) =>
  scope?.status === "active" && scope.participantKey === target.learnerId && scope.courseSlug === target.courseSlug;
const resultQuery = (query: Query) => async (sql: string, args: readonly (string | number | null)[]) => {
  const { rows } = await query(sql, args);
  return { rows: rows.map(row => ({ result: row.result })) };
};
const receiptQuery = (query: Query) => async (sql: string, args: readonly (string | number | null)[]) => {
  const { rows } = await query(sql, args);
  return { rows: rows.map(row => ({ kind: row.kind, fingerprint: row.fingerprint })) };
};

/** Connects only explicitly supplied trusted staging fixtures. No default route, keys, provider or runtime switch. */
export function createCourseSurveyRehearsal(binding: RehearsalBinding | null = null) {
  async function withCourse(query: Query, target: Target, expected?: Pick<Enrollment, "revision" | "enrollmentId">) {
    if (!binding) return null;
    const scope = await binding.currentEnrollment(query, target);
    if (!scope || !matchEnrollment(scope, target) || (expected &&
      (scope.revision !== expected.revision || scope.enrollmentId !== expected.enrollmentId))) return null;
    // All composed operations use publication → enrollment lock order. Do not
    // reuse this scope outside the transaction or build it from legacy progress.
    await query("select course_survey_private.lock_course_publication($1::text)", [scope.courseSlug]);
    const sql = resultQuery(query);
    const reader = { authorize: async () => ({ ...scope, enrollment: scope.status }), queryInSameTransaction: sql };
    const manifest = await createPinnedCourseManifestReader(reader)(scope.courseSlug, scope.revision);
    if (!manifest) return null;
    const firstContent = createCourseSurveyFirstContentCoordinator(binding.fingerprintKey, sql);
    const marker = await firstContent.claim(scope);
    const evidence = createCourseRequiredModuleEvidenceReader({
      fingerprintKey: binding.fingerprintKey, authorize: async () => scope, queryInSameTransaction: sql,
    });
    const proof = createCourseSurveyExactCompletionProof({
      fingerprintKey: binding.fingerprintKey, queryInSameTransaction: sql,
    });
    return { scope, manifest, marker, firstContent, evidence, proof, reader };
  }

  async function surveyContext(query: Query, course: NonNullable<Awaited<ReturnType<typeof withCourse>>>) {
    if (!binding) return null;
    const { scope } = course;
    const mapping = await binding.surveyMapping(query, scope);
    if (!mapping || mapping.revision !== scope.revision) return null;
    const snapshot = await course.evidence(scope.courseSlug, scope.revision);
    const completed = await course.proof.project(scope, snapshot);
    const state = completed.kind === "verified-completed" ? "verified-completed"
      : course.marker === "marked" ? "started"
      : scope.entryCoverage === "verified-since-enrollment" && snapshot?.evidence.length === 0
        ? "verified-before-first-content" : "unknown";
    return { mapping, state } as const;
  }

  const entry = createStagedCourseEntry(binding ? {
    withLockedEntry(target, visit) {
      return binding.transaction(async query => {
        const course = await withCourse(query, target);
        if (!course) return { kind: "unavailable" };
        const { scope } = course;
        return visit({ learnerId: scope.participantKey, enrollment: scope.status, status: "published",
          ...course.manifest.metadata }, {
          async readLesson(lessonKey) {
            const expected = await createPinnedCourseLessonDigestReader(course.reader)(scope.courseSlug, scope.revision, lessonKey);
            if (!expected) return null;
            const lesson = await binding.readLesson(query, scope, lessonKey);
            if (!lesson || lesson.lessonKey !== lessonKey || lesson.revision !== scope.revision
              || createHash("sha256").update(lesson.content, "utf8").digest("hex") !== expected) return null;
            return lesson;
          },
          recordFirstContentIntent: () => course.firstContent.recordIntent(scope),
        });
      });
    },
  } : null);

  const survey = createAuthenticatedCourseSurveySubmission(binding ? {
    fingerprintKey: binding.fingerprintKey,
    validateAnswers: binding.validateAnswers,
    withLockedSnapshot(target, write) {
      return binding.transaction(async query => {
        const course = await withCourse(query, target);
        if (!course) return "unavailable";
        const { scope } = course;
        const context = await surveyContext(query, course);
        if (!context) return "unavailable";
        const { mapping, state } = context;
        return write({
          learnerId: scope.participantKey, courseSlug: scope.courseSlug, publishedRevision: scope.revision,
          enrollment: scope.status, mapping, timing: { revision: scope.revision, state },
        }, receiptQuery(query));
      });
    },
  } : null);

  return {
    entry,
    survey,
    /** Server-side projection only. Never return the private scope from the callback to a client. */
    async projectSurveyOffer<T>(courseSlug: string, project: (
      scope: Enrollment, phase: "before" | "after", survey: SurveyRef, query: Query,
    ) => Promise<T | null>): Promise<T | null> {
      if (!binding) return null;
      try {
        const { supabase, user } = await requireUser();
        if (!user || user.is_anonymous === true) return null;
        await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true });
        return await binding.transaction(async query => {
          const course = await withCourse(query, { learnerId: user.id, courseSlug });
          if (!course) return null;
          const context = await surveyContext(query, course);
          if (!context) return null;
          const phase = context.state === "verified-before-first-content" ? "before"
            : context.state === "verified-completed" ? "after" : null;
          if (!phase) return null;
          const slot = deriveCourseSurveySlot(binding.fingerprintKey, { ...course.scope, phase });
          const { rows } = await query(
            "select exists (select 1 from course_survey_private.receipts where slot=$1::text) as present", [slot],
          );
          if (rows.length !== 1 || rows[0].present !== false) return null;
          return project(course.scope, phase, context.mapping[phase], query);
        });
      } catch { return null; }
    },
    async publish(courseSlug: string, sequence: number) {
      if (!binding) return "unavailable" as const;
      try {
        return await binding.transaction(query => createCourseRevisionPublisher({
          approvedEvent: selection => binding.approvedPublication(query, selection), queryInSameTransaction: resultQuery(query),
        })(courseSlug, sequence));
      } catch { return "unavailable" as const; }
    },
    async consumeVerifiedModuleEvent(sourceEventId: string) {
      if (!binding) return { event: "unavailable", completion: "unverified" } as const;
      try {
        return await binding.transaction(async query => {
          const event = await binding.verifiedModuleEvent(query, sourceEventId);
          if (!event || event.sourceEventId !== sourceEventId || event.scope.status !== "active"
            || event.verification !== "authoritative"
            || (event.kind !== "verified-completed" && event.kind !== "revoked")) {
            return { event: "unavailable", completion: "unverified" } as const;
          }
          const course = await withCourse(query,
            { learnerId: event.scope.participantKey, courseSlug: event.scope.courseSlug }, event.scope);
          if (!course) return { event: "unavailable", completion: "unverified" } as const;
          const recorded = await createCourseModuleEvidenceRecorder({
            fingerprintKey: binding.fingerprintKey, verifiedEvent: async () => event, queryInSameTransaction: resultQuery(query),
          })(sourceEventId);
          if (recorded !== "recorded" && recorded !== "replayed") return { event: recorded, completion: "unverified" } as const;
          const snapshot = await course.evidence(course.scope.courseSlug, course.scope.revision);
          return { event: recorded, completion: await course.proof.record(course.scope, snapshot) };
        });
      } catch { return { event: "unavailable", completion: "unverified" } as const; }
    },
  };
}
