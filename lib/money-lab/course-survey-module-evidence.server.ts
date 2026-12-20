import "server-only";

import { createHmac } from "node:crypto";
import { deriveCourseSurveyEnrollmentBoundary } from "./course-survey-first-content.server";

type Scope = Readonly<{ participantKey: string; enrollmentId: string; courseSlug: string; revision: string }>;
type AuthorizedScope = Scope & { readonly status: "active" | "inactive" | "unknown" };
type Query = (sql: string, args: readonly (string | number)[]) => Promise<{ rows: readonly { result: unknown }[] }>;
type VerifiedSourceEvent = Readonly<{
  scope: AuthorizedScope;
  sourceEventId: string;
  moduleKey: string;
  sequence: number;
  verification: "authoritative" | "unverified";
  kind: "verified-completed" | "revoked" | "unknown";
}>;
type RecorderBinding = Readonly<{
  fingerprintKey: Uint8Array;
  verifiedEvent: (sourceEventId: string) => Promise<VerifiedSourceEvent | null>;
  queryInSameTransaction: Query;
}>;
type ReaderBinding = Readonly<{
  fingerprintKey: Uint8Array;
  authorize: (target: { courseSlug: string; revision: string }) => Promise<AuthorizedScope | null>;
  queryInSameTransaction: Query;
}>;
type AppendResult = "recorded" | "replayed" | "conflict" | "out-of-order" | "invalid-transition" | "unavailable";

const appendSql = `select course_survey_private.append_required_module_event(
  $1::text,$2::text,$3::text,$4::text,$5::text,$6::bigint,$7::text,$8::text
) as result`;
const readSql = `select course_survey_private.read_required_module_evidence(
  $1::text,$2::text,$3::text,$4::text
) as result`;
const validId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
function checkedKey(value: Uint8Array): Buffer {
  const key = Buffer.from(value);
  if (key.length < 32) throw new Error("Module evidence key must be at least 32 bytes.");
  return key;
}

/** Source event ID is a lookup selector only. Never accept module state from a course client. */
export function createCourseModuleEvidenceRecorder(binding: RecorderBinding | null = null) {
  const key = binding ? checkedKey(binding.fingerprintKey) : null;
  return async (sourceEventId: string): Promise<AppendResult> => {
    if (!binding || !key || !validId(sourceEventId)) return "unavailable";
    try {
      const event = await binding.verifiedEvent(sourceEventId);
      if (!event || event.scope.status !== "active" || event.sourceEventId !== sourceEventId
        || event.verification !== "authoritative" || !validId(event.moduleKey)
        || !Number.isSafeInteger(event.sequence) || event.sequence < 1
        || (event.kind !== "verified-completed" && event.kind !== "revoked")) return "unavailable";

      const scope = deriveCourseSurveyEnrollmentBoundary(key, event.scope);
      const token = createHmac("sha256", key).update(JSON.stringify([
        "playbook-required-module-event-v1", ...scope, sourceEventId,
      ])).digest("hex");
      const { rows } = await binding.queryInSameTransaction(appendSql, [
        ...scope, event.moduleKey, event.sequence, token, event.kind,
      ]);
      const result = rows[0]?.result;
      return rows.length === 1 && (result === "recorded" || result === "replayed" || result === "conflict"
        || result === "out-of-order" || result === "invalid-transition") ? result : "unavailable";
    } catch { return "unavailable"; }
  };
}

/** Private snapshot for exact-completion authority, never a browser metadata response. */
export function createCourseRequiredModuleEvidenceReader(binding: ReaderBinding | null = null) {
  const key = binding ? checkedKey(binding.fingerprintKey) : null;
  return async (courseSlug: string, revision: string) => {
    if (!binding || !key || !validId(courseSlug) || !validId(revision)) return null;
    try {
      const scope = await binding.authorize({ courseSlug, revision });
      if (!scope || scope.status !== "active" || scope.courseSlug !== courseSlug || scope.revision !== revision) return null;
      const args = deriveCourseSurveyEnrollmentBoundary(key, scope);
      const { rows } = await binding.queryInSameTransaction(readSql, args);
      const data = rows[0]?.result;
      if (rows.length !== 1 || !object(data) || !object(data.manifest) || !Array.isArray(data.evidence)) return null;
      const manifest = data.manifest;
      if (manifest.courseSlug !== courseSlug || manifest.revision !== revision || typeof manifest.digest !== "string"
        || !/^[a-f0-9]{64}$/.test(manifest.digest) || !Array.isArray(manifest.modules)
        || manifest.modules.length < 1 || manifest.modules.length > 500 || data.evidence.length > 500) return null;
      const modules: { key: string; required: boolean }[] = [];
      const seenModules = new Set<string>();
      const requiredModules = new Set<string>();
      for (const item of manifest.modules) {
        if (!object(item) || !validId(item.key) || typeof item.required !== "boolean" || seenModules.has(item.key)) return null;
        seenModules.add(item.key);
        if (item.required) requiredModules.add(item.key);
        modules.push({ key: item.key, required: item.required });
      }
      if (!requiredModules.size) return null;
      const identity = { participantKey: scope.participantKey, enrollmentId: scope.enrollmentId, courseSlug, revision };
      const evidence: (Scope & { moduleKey: string; eventId: string; state: "verified-completed" | "revoked" })[] = [];
      const seenEvidence = new Set<string>();
      for (const event of data.evidence) {
        if (!object(event) || !validId(event.moduleKey) || !requiredModules.has(event.moduleKey)
          || typeof event.eventId !== "string" || !/^[a-f0-9]{64}$/.test(event.eventId) || seenEvidence.has(event.moduleKey)
          || (event.state !== "verified-completed" && event.state !== "revoked")) return null;
        seenEvidence.add(event.moduleKey);
        evidence.push({ ...identity, moduleKey: event.moduleKey, eventId: event.eventId, state: event.state });
      }
      return {
        enrollment: { ...identity, status: "active" as const },
        manifest: { courseSlug, revision, digest: manifest.digest, status: "published" as const, modules },
        evidence,
      };
    } catch { return null; }
  };
}
