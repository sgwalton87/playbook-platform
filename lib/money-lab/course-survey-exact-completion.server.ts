import "server-only";

import { createHmac } from "node:crypto";
import { deriveCourseSurveyEnrollmentBoundary } from "./course-survey-first-content.server";

type Scope = Readonly<{
  participantKey: string;
  enrollmentId: string;
  courseSlug: string;
  revision: string;
}>;
type CurrentSnapshot = Readonly<{
  enrollment: Scope & { status: "active" | "inactive" | "unknown" };
  manifest: Readonly<{
    courseSlug: string;
    revision: string;
    digest: string;
    status: "published" | "unpublished" | "unknown";
    modules: readonly Readonly<{ key: string; required: boolean }>[];
  }>;
  evidence: readonly (Scope & Readonly<{
    moduleKey: string;
    eventId: string;
    state: "verified-completed" | "started" | "revoked" | "stale" | "unknown";
  }>)[] | null;
}>;
type CompletionQuery = (
  sql: string,
  parameters: readonly string[],
) => Promise<{ rows: readonly Readonly<{ result: unknown }>[] }>;
type Projection =
  | Readonly<{ kind: "verified-completed"; revision: string }>
  | Readonly<{ kind: "unverified" }>;

const validId = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const sameScope = (left: Scope, right: Scope) => left.participantKey === right.participantKey
  && left.enrollmentId === right.enrollmentId && left.courseSlug === right.courseSlug && left.revision === right.revision;

function exactRequiredEvidence(scope: Scope, snapshot: CurrentSnapshot | null) {
  if (!snapshot || !sameScope(scope, snapshot.enrollment) || snapshot.enrollment.status !== "active") return null;
  const { manifest, evidence } = snapshot;
  if (manifest.courseSlug !== scope.courseSlug || manifest.revision !== scope.revision
    || manifest.status !== "published" || !/^[a-f0-9]{64}$/.test(manifest.digest)
    || !evidence || manifest.modules.length > 1000 || evidence.length > 1000) return null;
  const membership = new Map<string, boolean>();
  for (const entry of manifest.modules) {
    if (!validId(entry.key) || typeof entry.required !== "boolean" || membership.has(entry.key)) return null;
    membership.set(entry.key, entry.required);
  }
  const required = [...membership].filter(([, mandatory]) => mandatory).map(([id]) => id).sort();
  if (!required.length) return null;

  const events = new Map<string, (typeof evidence)[number]>();
  const eventIds = new Set<string>();
  for (const record of evidence) {
    if (!sameScope(scope, record) || !membership.has(record.moduleKey) || !validId(record.eventId)
      || events.has(record.moduleKey) || eventIds.has(record.eventId)) return null;
    events.set(record.moduleKey, record);
    eventIds.add(record.eventId);
  }

  const requiredEvents: readonly [string, string][] = required.flatMap(moduleKey => {
    const record = events.get(moduleKey);
    return record?.state === "verified-completed" ? [[moduleKey, record.eventId] as [string, string]] : [];
  });
  if (requiredEvents.length !== required.length) return null;
  return { manifestDigest: manifest.digest, requiredEvents };
}

const recordSql = `select course_survey_private.record_exact_completion(
  $1::text, $2::text, $3::text, $4::text, $5::text
) as result`;
const projectSql = `select course_survey_private.project_exact_completion(
  $1::text, $2::text, $3::text, $4::text, $5::text
) as result`;

/**
 * Default-dormant service port for AFTER eligibility only. The caller must derive scope,
 * immutable published curriculum and currently-effective module events from an
 * authoritative backend in a consistent transaction. Absence of that provider is unverified.
 */
export function createCourseSurveyExactCompletionProof(
  binding: { fingerprintKey: Uint8Array; queryInSameTransaction: CompletionQuery } | null = null,
) {
  const key = binding ? Buffer.from(binding.fingerprintKey) : null;
  if (key && key.length < 32) throw new Error("Course response fingerprint key must be at least 32 bytes.");

  function parameters(scope: Scope, snapshot: CurrentSnapshot | null): readonly string[] | null {
    const proof = exactRequiredEvidence(scope, snapshot);
    if (!key || !proof) return null;
    const boundary = deriveCourseSurveyEnrollmentBoundary(key, scope);
    const fingerprint = createHmac("sha256", key).update(JSON.stringify([
      "playbook-course-revision-completion-v1", ...boundary, proof.manifestDigest, proof.requiredEvents,
    ])).digest("hex");
    return [...boundary, fingerprint];
  }

  return {
    async record(scope: Scope, snapshot: CurrentSnapshot | null): Promise<"recorded" | "replayed" | "conflict" | "unverified"> {
      if (!binding) return "unverified";
      try {
        const args = parameters(scope, snapshot);
        if (!args) return "unverified";
        const { rows } = await binding.queryInSameTransaction(recordSql, args);
        const result = rows[0]?.result;
        return rows.length === 1 && (result === "recorded" || result === "replayed" || result === "conflict")
          ? result : "unverified";
      } catch { return "unverified"; }
    },
    async project(scope: Scope, snapshot: CurrentSnapshot | null): Promise<Projection> {
      if (!binding) return { kind: "unverified" };
      try {
        const args = parameters(scope, snapshot);
        if (args) {
          const { rows } = await binding.queryInSameTransaction(projectSql, args);
          if (rows.length === 1 && rows[0].result === true) return { kind: "verified-completed", revision: scope.revision };
        }
      } catch {
        // An unavailable authority or private proof never becomes an after-survey offer.
      }
      return { kind: "unverified" };
    },
  };
}
