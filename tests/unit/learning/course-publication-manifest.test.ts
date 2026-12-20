import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createCourseRevisionPublisher, createPinnedCourseManifestReader, createPinnedCourseLessonDigestReader,
} from "../../../lib/money-lab/course-publication-manifest.server";
import { createCourseSurveyExactCompletionProof } from "../../../lib/money-lab/course-survey-exact-completion.server";

vi.mock("server-only", () => ({}));

type Approved = NonNullable<Awaited<ReturnType<
  NonNullable<Parameters<typeof createCourseRevisionPublisher>[0]>["approvedEvent"]
>>>;
const db = new PGlite();
const revision = "opaque-r1";
const modules = [
  { key: "required", title: "Required lesson", required: true, contentDigest: "a".repeat(64) },
  { key: "optional", title: "Optional activity", required: false, contentDigest: "b".repeat(64) },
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
  ]) await db.exec(readFileSync(migration, "utf8"));
}, 30_000);
afterAll(() => db.close());

async function role<T>(who: "service_role" | "authenticated" | "anon", run: () => Promise<T>) {
  await db.exec(`set role ${who}`);
  try { return await run(); }
  finally { await db.exec("reset role"); }
}

const query = (sql: string, args: readonly (string | number | null)[]) =>
  db.query<{ result: unknown }>(sql, [...args]);
const entry = (courseSlug: string, sequence = 1, revisionId = revision) => ({
  courseSlug, revision: revisionId, sequence, action: "published" as const, title: "Synthetic Money Lab", modules,
});
const publish = (event: Approved) => createCourseRevisionPublisher({
  approvedEvent: async () => event,
  queryInSameTransaction: query,
})(event.courseSlug, event.sequence);
const readerBinding = {
  authorize: async (scope: { courseSlug: string; revision: string }) => ({ ...scope, enrollment: "active" as const }),
  queryInSameTransaction: query,
};
const read = createPinnedCourseManifestReader(readerBinding);
const readDigest = createPinnedCourseLessonDigestReader(readerBinding);

describe("immutable private course publication manifest", () => {
  it("publishes exact ordered metadata without projecting bodies or internal module digests", async () => {
    const course = "manifest-metadata";
    await role("service_role", async () => {
      expect(await publish(entry(course))).toBe("recorded");
      const result = await read(course, revision);
      expect(result).toEqual({
        metadata: { courseSlug: course, revision, title: "Synthetic Money Lab",
          lessons: [{ key: "required", title: "Required lesson" }, { key: "optional", title: "Optional activity" }] },
        completionManifest: { courseSlug: course, revision, status: "published",
          digest: expect.stringMatching(/^[a-f0-9]{64}$/),
          modules: [{ key: "required", required: true }, { key: "optional", required: false }] },
      });
      expect(JSON.stringify(result)).not.toContain(modules[0].contentDigest);
      expect(await read(course, "incorrect-revision")).toBeNull();
      expect(await readDigest(course, revision, "required")).toBe(modules[0].contentDigest);
      expect(await readDigest(course, revision, "wrong-lesson")).toBeNull();
      expect(await readDigest(course, "incorrect-revision", "required")).toBeNull();
      expect(await read("incorrect-course", revision)).toBeNull();
    });
  });

  it("keeps published revision content immutable and rejects gaps and stale withdrawal", async () => {
    const course = "manifest-order";
    const newer = "opaque-r2";
    await role("service_role", async () => {
      expect(await publish(entry(course))).toBe("recorded");
      expect(await publish(entry(course))).toBe("replayed");
      expect(await publish(entry(course, 3, newer))).toBe("out-of-order");
      expect(await publish({ ...entry(course, 2), modules: [{ ...modules[0], contentDigest: "c".repeat(64) }, modules[1]] }))
        .toBe("conflict");
      expect(await publish(entry(course, 2, newer))).toBe("recorded");
      expect(await publish({ courseSlug: course, revision, sequence: 3, action: "withdrawn" })).toBe("conflict");
      expect(await read(course, revision)).toBeNull();
      expect(await read(course, newer)).not.toBeNull();
      const withdrawal = { courseSlug: course, revision: newer, sequence: 3, action: "withdrawn" as const };
      expect(await publish(withdrawal)).toBe("recorded");
      expect(await publish(withdrawal)).toBe("replayed");
      expect(await publish(entry(course, 2, newer))).toBe("replayed");
      expect(await read(course, newer)).toBeNull();
      expect(await readDigest(course, newer, "required")).toBeNull();
    });
  });

  it("rejects metadata with a body, duplicate module keys, no required modules or altered scope", async () => {
    const course = "manifest-invalid";
    await role("service_role", async () => {
      const request = entry(course);
      const bodyBearing = [{ ...modules[0], body: "Fictional prohibited lesson body" }];
      expect(await publish({ ...request, modules: bodyBearing })).toBe("unavailable");
      await expect(db.query(`insert into course_survey_private.published_revision_manifests
        select $1::text,$2::text,$3::text,$4::jsonb,
          encode(sha256(convert_to(jsonb_build_array($1::text,$2::text,$3::text,$4::jsonb)::text,'UTF8')),'hex')`,
        [course, revision, "Synthetic", JSON.stringify(bodyBearing)]))
        .rejects.toMatchObject({ code: "23514", constraint: "course_manifest_metadata_only" });
      expect(await publish({ ...request, modules: [modules[0], modules[0]] })).toBe("unavailable");
      expect(await publish({ ...request, modules: [modules[1]] })).toBe("unavailable");
      const publisher = createCourseRevisionPublisher({ approvedEvent: async () => request, queryInSameTransaction: query });
      expect(await publisher("mismatched-course", 1)).toBe("unavailable");
      expect(await publisher(course, 2)).toBe("unavailable");
      expect(await read(course, revision)).toBeNull();
    });
  });

  it("keeps inactive/unknown enrollment and browser roles out of private publication storage", async () => {
    const course = "manifest-private";
    await role("service_role", async () => expect(await publish(entry(course))).toBe("recorded"));
    for (const enrollment of ["inactive", "unknown"] as const) {
      const privateQuery = vi.fn(query);
      const reader = createPinnedCourseManifestReader({ authorize: async scope => ({ ...scope, enrollment }), queryInSameTransaction: privateQuery });
      expect(await reader(course, revision)).toBeNull();
      expect(privateQuery).not.toHaveBeenCalled();
    }
    expect(await createPinnedCourseManifestReader()(course, revision)).toBeNull();
    expect(await createCourseRevisionPublisher()(course, 1)).toBe("unavailable");
    for (const who of ["anon", "authenticated"] as const) await role(who, async () => {
      expect(await read(course, revision)).toBeNull();
      expect(await publish(entry(course, 2, "forged-r2"))).toBe("unavailable");
      await expect(db.query("select * from course_survey_private.published_revision_manifests")).rejects.toThrow(/permission denied/i);
    });
    await role("service_role", async () => {
      await expect(db.query("delete from course_survey_private.revision_publication_events")).rejects.toThrow(/permission denied/i);
      await expect(db.query("update course_survey_private.published_revision_manifests set title = 'changed'")).rejects.toThrow(/permission denied/i);
    });
  });

  it("does not mistake a real pinned required-set manifest for learner completion evidence", async () => {
    const courseSlug = "manifest-is-not-completion";
    const scope = { courseSlug, revision, participantKey: "synthetic-student", enrollmentId: "synthetic-enrollment" };
    await role("service_role", async () => {
      expect(await publish(entry(courseSlug))).toBe("recorded");
      const result = await read(courseSlug, revision);
      expect(result).not.toBeNull();
      if (!result) throw new Error("Missing synthetic manifest");
      const proof = createCourseSurveyExactCompletionProof({ fingerprintKey: new Uint8Array(32).fill(5), queryInSameTransaction: query });
      const snapshot = { enrollment: { ...scope, status: "active" as const }, manifest: result.completionManifest };
      for (const evidence of [
        null,
        [{ ...scope, moduleKey: "optional", eventId: "optional-proof", state: "verified-completed" as const }],
        [{ ...scope, moduleKey: "required", eventId: "unverified-proof", state: "unknown" as const }],
      ]) expect(await proof.project(scope, { ...snapshot, evidence })).toEqual({ kind: "unverified" });
    });
  });
});
