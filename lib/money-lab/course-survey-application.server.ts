import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { createCourseSurveyRehearsal } from "./course-survey-rehearsal.server";

type Rehearsal = NonNullable<Parameters<typeof createCourseSurveyRehearsal>[0]>;
type Scope = Parameters<Rehearsal["surveyMapping"]>[1];
type Query = Parameters<Rehearsal["surveyMapping"]>[0];
type Ref = Readonly<{ id: string; version: number }>;
type Phase = "before" | "after";
type Mapping = Readonly<{ courseSlug: string; revision: string; before: Ref; after: Ref }>;
type Question = Readonly<{ id: string; prompt: string; required: false } & (
  { kind: "dropdown"; choices: readonly Readonly<{ id: string; label: string }>[] } | { kind: "paragraph" }
)>;
type Definition = Ref & Readonly<{ title: string; phase: "baseline" | "post"; questions: readonly Question[] }>;
type Release = Readonly<{
  releaseId: string;
  catalogRevision: string;
  preflight: { ok: boolean; revision: string; publishedCount: number; issues: readonly unknown[] };
  mappings: readonly Mapping[];
}>;
type Binding = Readonly<{
  rehearsal: Omit<Rehearsal, "surveyMapping" | "validateAnswers">;
  /** Returns current approved release candidates from a trusted server inventory. */
  coveredReleases: (query: Query, scope: Scope) => Promise<readonly Release[]>;
  catalog: {
    lookup: (id: string, version: number) => Definition | undefined;
    validateAnswers: Rehearsal["validateAnswers"];
  };
}>;

const id = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const tokenPattern = /^[a-f0-9]{64}$/;
const sameRef = (a: Ref, b: Ref) => a.id === b.id && a.version === b.version;

function sanitize(definition: Definition) {
  return definition.questions.map(q => q.kind === "dropdown"
    ? { id: q.id, prompt: q.prompt, type: "dropdown" as const, choices: q.choices.map(c => ({ id: c.id, label: c.label })) }
    : { id: q.id, prompt: q.prompt, type: "paragraph" as const });
}

function interaction(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) return null;
  const { phase, disposition, offerToken, answers } = input as Record<string, unknown>;
  if ((phase !== "before" && phase !== "after") || typeof offerToken !== "string" || !tokenPattern.test(offerToken)) return null;
  const fields = Object.keys(input);
  if (!fields.includes("phase") || !fields.includes("disposition") || !fields.includes("offerToken")) return null;
  if (disposition === "skipped" && fields.length === 3) return { phase, offerToken, payload: { phase, disposition } } as const;
  if (disposition === "submitted" && fields.length === 4 && fields.includes("answers")) {
    return { phase, offerToken, payload: { phase, disposition, answers } } as const;
  }
  return null;
}

/** Dormant app-facing adapter. The existing course route is deliberately not mounted here. */
export function createCourseSurveyApplication(binding: Binding | null = null) {
  const key = binding ? Buffer.from(binding.rehearsal.fingerprintKey) : null;
  if (key && key.length < 32) throw new Error("Course survey offer key must be at least 32 bytes.");

  function sign(scope: Scope, phase: Phase, ref: Ref, release: Release): string {
    if (!key) throw new Error("Course survey offers are unavailable.");
    return createHmac("sha256", key).update(JSON.stringify([
      "playbook-course-survey-offer-v1", scope.participantKey, scope.enrollmentId, scope.courseSlug,
      scope.revision, release.releaseId, release.catalogRevision, phase, ref.id, ref.version,
    ])).digest("hex");
  }

  async function select(query: Query, scope: Scope) {
    if (!binding) return null;
    const releases = await binding.coveredReleases(query, scope);
    if (releases.length !== 1) return null;
    const release = releases[0];
    if (!id(release.releaseId) || !id(release.catalogRevision) || release.preflight.ok !== true
      || release.preflight.revision !== release.catalogRevision || release.preflight.issues.length
      || !Number.isSafeInteger(release.preflight.publishedCount) || release.preflight.publishedCount < 1
      || release.preflight.publishedCount !== release.mappings.length
      || new Set(release.mappings.map(candidate => candidate.courseSlug)).size !== release.mappings.length) return null;
    const mapping = release.mappings.find(candidate => candidate.courseSlug === scope.courseSlug);
    if (!mapping || mapping.revision !== scope.revision || mapping.before.id === mapping.after.id) return null;
    const resolve = (ref: Ref, phase: Definition["phase"]) => {
      if (!id(ref.id) || !Number.isSafeInteger(ref.version) || ref.version < 1) return null;
      const definition = binding.catalog.lookup(ref.id, ref.version);
      return definition && sameRef(definition, ref) && definition.phase === phase ? definition : null;
    };
    const before = resolve(mapping.before, "baseline");
    const after = resolve(mapping.after, "post");
    if (!before || !after) return null;
    return { release, mapping, before, after };
  }

  function rehearsal(input: ReturnType<typeof interaction> = null) {
    return createCourseSurveyRehearsal(binding ? {
      ...binding.rehearsal,
      validateAnswers: binding.catalog.validateAnswers,
      async surveyMapping(query, scope) {
        const on = await select(query, scope);
        if (!on) return null;
        if (input && !timingSafeEqual(Buffer.from(input.offerToken, "hex"), Buffer.from(sign(
          scope, input.phase, on.mapping[input.phase], on.release,
        ), "hex"))) return null;
        return on.mapping;
      },
    } : null);
  }
  const open = rehearsal();

  return {
    async entry(courseSlug: string) {
      if (!id(courseSlug)) return { kind: "unavailable" as const };
      return open.entry(courseSlug, { kind: "metadata" });
    },
    async lesson(courseSlug: string, lessonKey: string, expectedRevision: string) {
      if (!id(courseSlug) || !id(lessonKey) || !id(expectedRevision)) return { kind: "unavailable" as const };
      return open.entry(courseSlug, { kind: "lesson", lessonKey, expectedRevision });
    },
    async offer(courseSlug: string) {
      if (!id(courseSlug)) return null;
      return open.projectSurveyOffer(courseSlug, async (scope, phase, selected, query) => {
        const on = await select(query, scope);
        if (!on || !sameRef(on.mapping[phase], selected)) return null;
        const content = on[phase];
        return { phase, optional: true as const, title: content.title, questions: sanitize(content),
          offerToken: sign(scope, phase, selected, on.release) };
      });
    },
    async submit(courseSlug: string, body: unknown) {
      if (!id(courseSlug)) return "unavailable" as const;
      const input = interaction(body);
      if (!input) return "unavailable" as const;
      const state = await rehearsal(input).survey(courseSlug, input.payload);
      return state === "accepted" || state === "replayed" ? "saved" as const : "unavailable" as const;
    },
  };
}
