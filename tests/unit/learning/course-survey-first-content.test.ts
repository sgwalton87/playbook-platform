import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCourseSurveyFirstContentCoordinator } from "../../../lib/money-lab/course-survey-first-content.server";
import { createPostgresCourseSurveyWriter } from "../../../lib/money-lab/course-survey-postgres.server";

vi.mock("server-only", () => ({}));

const db = new PGlite();
const key = new Uint8Array(32).fill(9);
const survey = { id: "synthetic-baseline", version: 1 };
const revision = "fixture-revision-1";

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    alter default privileges grant all on tables to anon, authenticated, service_role;
    alter default privileges grant execute on functions to anon, authenticated, service_role;`);
  for (const path of [
    "supabase/migrations/20261218182639_course_survey_private_storage.sql",
    "supabase/migrations/20261218190133_course_survey_first_content_boundary.sql",
  ]) await db.exec(readFileSync(path, "utf8"));
}, 30_000);
afterAll(() => db.close());

function setup(series: string, participantKey = "synthetic-student", publishedRevision = revision) {
  const scope = { participantKey, enrollmentId: "synthetic-enrollment", courseSlug: series, revision: publishedRevision };
  const coordinator = createCourseSurveyFirstContentCoordinator(key,
    (sql, args) => db.query<{ result: unknown }>(sql, [...args]));
  const writer = (access?: "replay-only") => createPostgresCourseSurveyWriter({
    fingerprintKey: key,
    authorize: async ({ phase }) => ({ ...scope, survey, phase, access }),
    validateAnswers: (_survey, answers) => Object.keys(answers).every(name => name === "confidence"),
  }, (sql, args) => db.query<{ kind: unknown; fingerprint: unknown }>(sql, [...args]));
  const baseline = { courseSlug: series, revision: publishedRevision, phase: "before", survey,
    disposition: "submitted", answers: { confidence: "choice-1" } };
  return { scope, coordinator, writer, baseline };
}
async function role<T>(who: "service_role" | "authenticated" | "anon", run: () => Promise<T>) {
  await db.exec(`set role ${who}`);
  try { return await run(); }
  finally { await db.exec("reset role"); }
}

describe("durable course-survey first-content boundary", () => {
  it("fails closed on a new baseline without an authorized boundary and leaves after independent", async () => {
    const { writer, baseline } = setup("boundary-required");
    await role("service_role", async () => {
      expect(await writer()(baseline)).toBe("unavailable");
      expect(await writer()({ ...baseline, phase: "after" })).toBe("accepted");
    });
  });

  it("cannot insert a late baseline after first-content intent; exact older receipts remain replayable", async () => {
    const early = setup("boundary-baseline-first");
    const late = setup("boundary-content-first");
    await role("service_role", async () => {
      expect(await early.coordinator.claim(early.scope)).toBe("unmarked");
      expect(await early.writer()(early.baseline)).toBe("accepted");
      expect(await early.coordinator.recordIntent(early.scope)).toBe(true);
      expect(await early.coordinator.claim(early.scope)).toBe("marked");
      expect(await early.writer("replay-only")(early.baseline)).toBe("replayed");
      expect(await early.writer("replay-only")({ ...early.baseline, answers: { confidence: "other" } })).toBe("conflict");

      expect(await late.coordinator.recordIntent(late.scope)).toBe(true);
      expect(await late.coordinator.recordIntent(late.scope)).toBe(true);
      expect(await late.writer()(late.baseline)).toBe("unavailable");
      expect(await late.writer("replay-only")(late.baseline)).toBe("unavailable");
    });

    const { rows } = await db.query(`select r.course_slug, a.payload from course_survey_private.receipts r
      join course_survey_private.answers a using (slot) where r.course_slug like 'boundary-%-first'`);
    expect(rows).toEqual([{ course_slug: "boundary-baseline-first", payload: { confidence: "choice-1" } }]);
  });

  it("keeps enrollment binding immutable and isolates different learners and exact revisions", async () => {
    const published = setup("boundary-context");
    const differentRevision = setup("boundary-context", published.scope.participantKey, "fixture-revision-2");
    const differentLearner = setup("boundary-context", "another-synthetic-student");
    await role("service_role", async () => {
      expect(await published.coordinator.recordIntent(published.scope)).toBe(true);
      await expect(published.coordinator.claim({ ...published.scope, enrollmentId: "other-enrollment" }))
        .rejects.toMatchObject({ code: "42501" });
      expect(await published.coordinator.claim(published.scope)).toBe("marked");
      expect(await differentRevision.coordinator.claim(differentRevision.scope)).toBe("unmarked");
      expect(await differentLearner.coordinator.claim(differentLearner.scope)).toBe("unmarked");
    });
    const { rows } = await db.query<{ enrollment_binding: string }>(
      "select enrollment_binding from course_survey_private.first_content_boundaries where course_slug='boundary-context'",
    );
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map(row => row.enrollment_binding)).size).toBe(3);
    expect(rows.every(row => /^[a-f0-9]{64}$/.test(row.enrollment_binding))).toBe(true);
  });

  it("does not give browser roles access or let the trusted writer mutate a marker", async () => {
    const { coordinator, scope } = setup("boundary-permissions");
    for (const client of ["anon", "authenticated"] as const) await role(client, async () => {
      await expect(coordinator.claim(scope)).rejects.toThrow(/permission denied/i);
      await expect(coordinator.recordIntent(scope)).rejects.toThrow(/permission denied/i);
      await expect(db.query("select * from course_survey_private.first_content_intents")).rejects.toThrow(/permission denied/i);
    });
    await role("service_role", async () => {
      expect(await coordinator.recordIntent(scope)).toBe(true);
      await expect(db.query("delete from course_survey_private.first_content_intents")).rejects.toThrow(/permission denied/i);
      await expect(db.query("update course_survey_private.first_content_boundaries set course_revision = 'altered'"))
        .rejects.toThrow(/permission denied/i);
      await expect(db.query("select payload from course_survey_private.answers")).rejects.toThrow(/permission denied/i);
    });
  });
});
