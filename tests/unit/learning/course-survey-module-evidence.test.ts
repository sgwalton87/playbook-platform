import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCourseRevisionPublisher } from "../../../lib/money-lab/course-publication-manifest.server";
import { createCourseSurveyExactCompletionProof } from "../../../lib/money-lab/course-survey-exact-completion.server";
import { deriveCourseSurveyEnrollmentBoundary } from "../../../lib/money-lab/course-survey-first-content.server";
import { createCourseModuleEvidenceRecorder, createCourseRequiredModuleEvidenceReader } from "../../../lib/money-lab/course-survey-module-evidence.server";

vi.mock("server-only", () => ({}));

type Binding = NonNullable<Parameters<typeof createCourseModuleEvidenceRecorder>[0]>;
type Event = NonNullable<Awaited<ReturnType<Binding["verifiedEvent"]>>>;
const db = new PGlite();
const key = new Uint8Array(32).fill(4);
const revision = "fictional-revision-1";
const modules = [
  { key: "lesson-one", title: "First required module", required: true, contentDigest: "1".repeat(64) },
  { key: "lesson-two", title: "Second required module", required: true, contentDigest: "2".repeat(64) },
  { key: "optional", title: "Optional module", required: false, contentDigest: "3".repeat(64) },
];

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    alter default privileges grant all on tables to anon, authenticated, service_role;
    alter default privileges grant execute on functions to anon, authenticated, service_role;`);
  for (const migration of [
    "supabase/migrations/20261218182639_course_survey_private_storage.sql",
    "supabase/migrations/20261218190133_course_survey_first_content_boundary.sql",
    "supabase/migrations/20261218192342_course_survey_exact_revision_completion.sql",
    "supabase/migrations/20261218193234_course_survey_immutable_publication_manifest.sql",
    "supabase/migrations/20261218194553_course_survey_pinned_module_events.sql",
  ]) await db.exec(readFileSync(migration, "utf8"));
}, 30_000);
afterAll(() => db.close());

const query = (sql: string, args: readonly (string | number | null)[]) =>
  db.query<{ result: unknown }>(sql, [...args]);
async function role<T>(who: "service_role" | "authenticated" | "anon", run: () => Promise<T>) {
  await db.exec(`set role ${who}`);
  try { return await run(); }
  finally { await db.exec("reset role"); }
}
const publish = (courseSlug: string, revisionId = revision, sequence = 1, action: "published" | "withdrawn" = "published") =>
  createCourseRevisionPublisher({
    approvedEvent: async () => action === "withdrawn" ? { courseSlug, revision: revisionId, sequence, action }
      : { courseSlug, revision: revisionId, sequence, action, title: "Fictional module survey course", modules },
    queryInSameTransaction: query,
  })(courseSlug, sequence);

function fixture(courseSlug: string, revisionId = revision) {
  const scope = { courseSlug, revision: revisionId, participantKey: "fictional-learner", enrollmentId: "fictional-enrollment", status: "active" as const };
  const approved = new Map<string, Event>();
  const recorder = createCourseModuleEvidenceRecorder({
    fingerprintKey: key, verifiedEvent: async id => approved.get(id) ?? null, queryInSameTransaction: query,
  });
  const source = (sourceEventId: string, patch: Partial<Event> = {}) => {
    approved.set(sourceEventId, {
      scope, sourceEventId, moduleKey: "lesson-one", sequence: 1, verification: "authoritative", kind: "verified-completed", ...patch,
    });
    return recorder(sourceEventId);
  };
  const read = (override = scope) => createCourseRequiredModuleEvidenceReader({
    fingerprintKey: key, authorize: async () => override, queryInSameTransaction: query,
  })(courseSlug, revisionId);
  const proof = createCourseSurveyExactCompletionProof({ fingerprintKey: key, queryInSameTransaction: query });
  return { scope, source, read, proof };
}

describe("private revision-pinned required-module evidence", () => {
  it("constructs exact completion only from every required stable source event; revocation wins", async () => {
    const course = "events-required-proof";
    const { scope, source, read, proof } = fixture(course);
    await role("service_role", async () => {
      expect(await publish(course)).toBe("recorded");
      expect(await read()).toBeNull();
      expect(await source("unsigned-source", { verification: "unverified" })).toBe("unavailable");
      expect(await source("optional-source", { moduleKey: "optional" })).toBe("unavailable");
      expect(await source("signed-one")).toBe("recorded");
      const partial = await read();
      expect(partial?.evidence.map(item => item.moduleKey)).toEqual(["lesson-one"]);
      expect(await proof.record(scope, partial)).toBe("unverified");
      expect(await source("signed-two", { moduleKey: "lesson-two" })).toBe("recorded");
      const full = await read();
      expect(full?.evidence.map(item => item.moduleKey)).toEqual(["lesson-one", "lesson-two"]);
      expect(await proof.record(scope, full)).toBe("recorded");
      expect(await proof.project(scope, full)).toEqual({ kind: "verified-completed", revision });
      expect(await source("verified-revocation", { sequence: 2, kind: "revoked" })).toBe("recorded");
      expect(await source("signed-one")).toBe("replayed");
      const revoked = await read();
      expect(revoked?.evidence[0].state).toBe("revoked");
      expect(await proof.project(scope, revoked)).toEqual({ kind: "unverified" });
      expect(await source("verified-recompletion", { sequence: 3 })).toBe("recorded");
      expect(await proof.record(scope, await read())).toBe("conflict");
    });
  });

  it("denies gaps, changed retries, reused event IDs and transitions that are not authoritative", async () => {
    const course = "events-order";
    const { source, scope } = fixture(course);
    await role("service_role", async () => {
      expect(await publish(course)).toBe("recorded");
      expect(await source("gap", { sequence: 3 })).toBe("out-of-order");
      expect(await source("revocation-without-completion", { kind: "revoked" })).toBe("invalid-transition");
      expect(await source("normal")).toBe("recorded");
      expect(await source("normal")).toBe("replayed");
      expect(await source("normal", { moduleKey: "lesson-two" })).toBe("conflict");
      expect(await source("changed")).toBe("conflict");
      expect(await source("repeated-completion", { sequence: 2 })).toBe("invalid-transition");
      expect(await source("unknown-source", { kind: "unknown" })).toBe("unavailable");
      const [slot] = deriveCourseSurveyEnrollmentBoundary(key, scope);
      await expect(db.query(`insert into course_survey_private.required_module_events values ($1,$2,$3,$4,$5)`,
        [slot, "optional", 1, "4".repeat(64), "verified-completed"])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`insert into course_survey_private.required_module_events values ($1,$2,$3,$4,$5)`,
        [slot, "lesson-one", 9, "5".repeat(64), "revoked"])).rejects.toMatchObject({ code: "22023" });
    });
  });

  it("fails closed for stale revision, inactive enrollment, different enrollment or unpublished course", async () => {
    const course = "events-publication-scope";
    const old = fixture(course);
    const fresh = fixture(course, "fictional-revision-2");
    await role("service_role", async () => {
      expect(await publish(course)).toBe("recorded");
      expect(await old.source("inactive", { scope: { ...old.scope, status: "inactive" } })).toBe("unavailable");
      expect(await old.source("old-valid")).toBe("recorded");
      expect(await old.read({ ...old.scope, enrollmentId: "wrong-enrollment" })).toBeNull();
      expect(await publish(course, "fictional-revision-2", 2)).toBe("recorded");
      expect(await old.read()).toBeNull();
      expect(await old.source("old-valid")).toBe("unavailable");
      expect(await fresh.read()).toBeNull();
      expect(await fresh.source("new-pinned")).toBe("recorded");
      expect((await fresh.read())?.evidence).toHaveLength(1);
      expect(await publish(course, "fictional-revision-2", 3, "withdrawn")).toBe("recorded");
      expect(await fresh.read()).toBeNull();
      expect(await fresh.source("new-pinned")).toBe("unavailable");
    });
  });

  it("keeps opaque tokens and state private, and cannot mutate historical evidence", async () => {
    const course = "events-private";
    const { source, read, scope } = fixture(course);
    await role("service_role", async () => expect(await publish(course)).toBe("recorded"));
    for (const who of ["anon", "authenticated"] as const) await role(who, async () => {
      expect(await source("forbidden-client")).toBe("unavailable");
      expect(await read()).toBeNull();
      await expect(db.query("select * from course_survey_private.required_module_events")).rejects.toThrow(/permission denied/i);
    });
    await role("service_role", async () => {
      expect(await source("raw-fixture-id-not-stored")).toBe("recorded");
      expect((await read())?.evidence[0].eventId).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify((await read())?.evidence)).not.toContain("raw-fixture-id-not-stored");
      await expect(db.query("delete from course_survey_private.required_module_events")).rejects.toThrow(/permission denied/i);
      await expect(db.query("update course_survey_private.required_module_events set event_kind='revoked'"))
        .rejects.toThrow(/permission denied/i);
    });
    expect(await createCourseRequiredModuleEvidenceReader()(course, revision)).toBeNull();
    expect(await createCourseModuleEvidenceRecorder()("not-bound")).toBe("unavailable");

    // Confirm the authorized snapshot SELECT does not require a writable transaction.
    await db.transaction(async tx => {
      await tx.exec("set transaction read only; set local role service_role;");
      const reader = createCourseRequiredModuleEvidenceReader({
        fingerprintKey: key, authorize: async () => scope,
        queryInSameTransaction: (sql, args) => tx.query<{ result: unknown }>(sql, [...args]),
      });
      expect((await reader(course, revision))?.evidence).toHaveLength(1);
    });
  });
});
