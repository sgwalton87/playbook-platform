import "server-only";

import { createHmac } from "node:crypto";
import { deriveCourseSurveySlot } from "./course-survey-writer.server";

type VerifiedScope = Readonly<{
  participantKey: string;
  enrollmentId: string;
  courseSlug: string;
  revision: string;
}>;
type BoundaryQuery = (
  sql: string,
  parameters: readonly string[],
) => Promise<{ rows: readonly Readonly<{ result: unknown }>[] }>;

const claimSql = `select course_survey_private.claim_first_content_boundary(
  $1::text, $2::text, $3::text, $4::text
) as result`;
const markSql = `select course_survey_private.record_first_content_intent(
  $1::text, $2::text, $3::text, $4::text
) as result`;
const safeId = (id: unknown) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

/** Shared private scope derivation; never send the enrollment commitment or slot to a browser. */
export function deriveCourseSurveyEnrollmentBoundary(
  key: Uint8Array,
  scope: VerifiedScope,
): readonly [slot: string, enrollment: string, course: string, revision: string] {
  if (![scope.participantKey, scope.enrollmentId, scope.courseSlug, scope.revision].every(safeId)) {
    throw new Error("Invalid verified course delivery scope.");
  }
  const slot = deriveCourseSurveySlot(key, { ...scope, phase: "before" });
  const enrollment = createHmac("sha256", key).update(JSON.stringify([
    "playbook-course-survey-enrollment-v1", scope.participantKey, scope.courseSlug, scope.revision, scope.enrollmentId,
  ])).digest("hex");
  return [slot, enrollment, scope.courseSlug, scope.revision];
}

/**
 * Bind an already-authorized immutable scope to a trusted executor inside the caller's
 * transaction. No default executor, enrollment/revision discovery, or activation.
 * An unmarked result is not affirmative proof of pre-content eligibility.
 */
export function createCourseSurveyFirstContentCoordinator(
  fingerprintKey: Uint8Array,
  queryInSameTransaction: BoundaryQuery,
) {
  const key = Buffer.from(fingerprintKey);
  if (key.length < 32) throw new Error("Course response fingerprint key must be at least 32 bytes.");


  return {
    async claim(scope: VerifiedScope): Promise<"unmarked" | "marked"> {
      const { rows } = await queryInSameTransaction(claimSql, deriveCourseSurveyEnrollmentBoundary(key, scope));
      const value = rows[0]?.result;
      if (rows.length === 1 && (value === "unmarked" || value === "marked")) return value;
      throw new Error("Unexpected course delivery boundary response.");
    },
    async recordIntent(scope: VerifiedScope): Promise<true> {
      const { rows } = await queryInSameTransaction(markSql, deriveCourseSurveyEnrollmentBoundary(key, scope));
      if (rows.length === 1 && rows[0].result === true) return true;
      throw new Error("First content intent was not recorded.");
    },
  };
}
