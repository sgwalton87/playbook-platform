import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

type Phase = "before" | "after";
type SurveyRef = Readonly<{ id: string; version: number }>;
type Answers = Readonly<Record<string, string>>;
type Disposition = "submitted" | "skipped";
type Scope = Readonly<{
  participantKey: string;
  /** Affirmative server-side authorization for within-revision measurement only. */
  allowCoursePairing?: true;
  access?: "replay-only";
  courseSlug: string;
  revision: string;
  phase: Phase;
  survey: SurveyRef;
}>;
type WriteRequest = Readonly<{
  courseSlug: string;
  revision: string;
  phase: Phase;
  survey: SurveyRef;
}> & (
  | Readonly<{ disposition: "submitted"; answers: Answers }>
  | Readonly<{ disposition: "skipped" }>
);
type PrivateWrite = Readonly<{
  receipt: Readonly<{
    slot: string;
    pairingKey: string | null;
    courseSlug: string;
    revision: string;
    phase: Phase;
    survey: SurveyRef;
    disposition: Disposition;
    fingerprint: string;
  }>;
  /** The backend persists response separately from the receipt, atomically. */
  response: Readonly<{ answers: Answers }> | null;
}>;
type PrivateDependencies = Readonly<{
  /** Supply the same protected, stable 32+ byte key across server instances. */
  fingerprintKey: Uint8Array;
  /** Derive scope from authoritative authenticated enrollment and course survey lifecycle. */
  authorize: (input: Readonly<{ courseSlug: string; phase: Phase }>) => Promise<Scope | null>;
  validateAnswers: (survey: SurveyRef, answers: Answers) => boolean;
  /** Read only the existing digest for the actor’s computed slot, never create a receipt. */
  readFingerprint?: (slot: string) => Promise<string | null>;
  /** Service-only adapter. Atomic insert-if-absent on receipt.slot; never update on conflict.
   * Persist receipt and response together or neither. On duplicate return only winning digest.
   */
  writeOnce: (record: PrivateWrite) => Promise<
    { kind: "inserted" } | { kind: "existing"; fingerprint: string }
  >;
}>;
type WriteResult = "accepted" | "replayed" | "conflict" | "invalid" | "unavailable";

function plainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
}

function safeId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

function isSurveyRef(value: unknown): value is SurveyRef {
  return plainObject(value) && Object.keys(value).length === 2 && safeId(value.id)
    && typeof value.version === "number" && Number.isSafeInteger(value.version) && value.version > 0;
}

function parseRequest(value: unknown): WriteRequest | null {
  if (!plainObject(value) || !safeId(value.courseSlug) || !safeId(value.revision)
    || (value.phase !== "before" && value.phase !== "after") || !isSurveyRef(value.survey)) return null;

  const { courseSlug, revision, phase, survey, disposition } = value;
  const request = { courseSlug, revision, phase, survey: { id: survey.id, version: survey.version } } as const;
  if (disposition === "skipped" && Object.keys(value).length === 5) return { ...request, disposition };
  if (disposition !== "submitted" || Object.keys(value).length !== 6 || !plainObject(value.answers)) return null;
  const entries = Object.entries(value.answers);
  if (entries.length > 50 || entries.some(([key, answer]) => !safeId(key)
    || typeof answer !== "string" || answer.length > 1000 || !answer.length)) return null;
  const answers = Object.fromEntries(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) as Record<string, string>;
  return { ...request, disposition, answers };
}

/** Same per-phase storage slot is used by the survey writer and delivery coordinator. */
export function deriveCourseSurveySlot(
  key: Uint8Array,
  scope: Pick<Scope, "participantKey" | "courseSlug" | "revision" | "phase">,
): string {
  if (key.length < 32) throw new Error("Course response fingerprint key must be at least 32 bytes.");
  return createHmac("sha256", key).update(JSON.stringify([
    "playbook-course-survey-slot-v1", scope.participantKey, scope.courseSlug, scope.revision, scope.phase,
  ])).digest("hex");
}

function equalDigest(left: string, right: string): boolean {
  return /^[a-f0-9]{64}$/.test(left) && /^[a-f0-9]{64}$/.test(right)
    && timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

/** Private service boundary only. No direct client/store accessor, endpoint, or learner write. */
export function createPrivateCourseSurveyWriter(dependencies: PrivateDependencies) {
  const key = Buffer.from(dependencies.fingerprintKey);
  if (key.length < 32) throw new Error("Course response fingerprint key must be at least 32 bytes.");

  const digest = (type: string, values: readonly unknown[]) =>
    createHmac("sha256", key).update(JSON.stringify([type, ...values])).digest("hex");

  return async (untrusted: unknown): Promise<WriteResult> => {
    try {
      const request = parseRequest(untrusted);
      if (!request) return "invalid";
      const scope = await dependencies.authorize({ courseSlug: request.courseSlug, phase: request.phase });
      if (!scope || !safeId(scope.participantKey) || request.courseSlug !== scope.courseSlug
        || request.revision !== scope.revision || request.phase !== scope.phase
        || request.survey.id !== scope.survey.id || request.survey.version !== scope.survey.version) {
        return "unavailable";
      }
      const answers = request.disposition === "submitted" ? request.answers : null;
      if (answers && !dependencies.validateAnswers(scope.survey, answers)) return "invalid";

      // One slot per participant, course revision and phase. A new survey version
      // in the same slot is a conflicting retry, not a second accepted submission.
      const slot = deriveCourseSurveySlot(key, scope);
      const survey = { id: scope.survey.id, version: scope.survey.version };
      const pairingKey = answers && scope.allowCoursePairing === true
        ? digest("playbook-course-survey-pairing-v1", [scope.participantKey, scope.courseSlug, scope.revision])
        : null;
      const fingerprint = digest("playbook-course-survey-payload-v1", [
        slot, survey.id, survey.version, request.disposition, answers ? Object.entries(answers) : null,
        ...(pairingKey ? [pairingKey] : []),
      ]);
      if (scope.access === "replay-only") {
        const existing = await dependencies.readFingerprint?.(slot);
        if (!existing) return "unavailable";
        return equalDigest(fingerprint, existing) ? "replayed" : "conflict";
      }
      const result = await dependencies.writeOnce({
        receipt: {
          slot, pairingKey, courseSlug: scope.courseSlug, revision: scope.revision,
          phase: scope.phase, survey, disposition: request.disposition, fingerprint,
        },
        response: answers ? { answers } : null,
      });
      if (result.kind === "inserted") return "accepted";
      return equalDigest(fingerprint, result.fingerprint) ? "replayed" : "conflict";
    } catch {
      return "unavailable";
    }
  };
}
