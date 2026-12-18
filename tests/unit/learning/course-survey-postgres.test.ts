import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createPostgresCourseSurveyWriter } from "../../../lib/money-lab/course-survey-postgres.server";

vi.mock("server-only", () => ({}));

const MIGRATION = "supabase/migrations/20261218182639_course_survey_private_storage.sql";
let db: PGlite;
async function role<T>(name: "service_role" | "anon" | "authenticated", operation: () => Promise<T>) {
  await db.exec(`set role ${name}`);
  try { return await operation(); }
  finally { await db.exec("reset role"); }
}

function fixture(courseSlug: string, participantKey = "fictional-learner-A", pairing = false) {
  const surveys = { before: { id: "fictional-baseline", version: 1 }, after: { id: "fictional-feedback", version: 1 } };
  const revision = "fictional-revision-1";
  const writer = createPostgresCourseSurveyWriter({
    fingerprintKey: new Uint8Array(32).fill(5),
    authorize: async ({ courseSlug: target, phase }) => target === courseSlug ? {
      courseSlug, phase, revision, participantKey, survey: surveys[phase], allowCoursePairing: pairing ? true : undefined,
    } : null,
    validateAnswers: (_survey, answers) => Object.keys(answers).every(key => key === "confidence"),
  }, (sql, parameters) => db.query<{ kind: unknown; fingerprint: unknown }>(sql, [...parameters]));
  const submit = (phase: "before" | "after", confidence = "choice-1") => writer({
    courseSlug, revision, phase, survey: surveys[phase], disposition: "submitted", answers: { confidence },
  });
  const skip = () => writer({ courseSlug, revision, phase: "before", survey: surveys.before, disposition: "skipped" });
  return { submit, skip };
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    alter default privileges grant all on tables to anon, authenticated, service_role;
    alter default privileges grant execute on functions to anon, authenticated, service_role;`);
  await db.exec(readFileSync(MIGRATION, "utf8"));
});
afterAll(() => db?.close());

describe("private course survey database contract", () => {
  it("atomically stores a receipt and its answer row once; conflicts leave both unchanged", async () => {
    const { submit } = fixture("fictional-retry");
    await role("service_role", async () => {
      expect(await submit("before")).toBe("accepted");
      expect(await submit("before")).toBe("replayed");
      expect(await submit("before", "choice-2")).toBe("conflict");
    });
    const result = await db.query(`select r.disposition, a.payload, r.pairing_key
      from course_survey_private.receipts r join course_survey_private.answers a using (slot)
      where r.course_slug = 'fictional-retry'`);
    expect(result.rows).toEqual([{ disposition: "submitted", payload: { confidence: "choice-1" }, pairing_key: null }]);
  });

  it("keeps skips immutable and only pairs approved submissions within the same course revision", async () => {
    const skipped = fixture("fictional-optional", "fictional-learner-A", true);
    const paired = fixture("fictional-paired", "fictional-learner-A", true);
    const elsewhere = fixture("fictional-other-course", "fictional-learner-A", true);
    await role("service_role", async () => {
      expect(await skipped.skip()).toBe("accepted");
      expect(await skipped.skip()).toBe("replayed");
      expect(await skipped.submit("before")).toBe("conflict");
      expect(await paired.submit("before")).toBe("accepted");
      expect(await paired.submit("after")).toBe("accepted");
      expect(await elsewhere.submit("before")).toBe("accepted");
    });
    const { rows } = await db.query<{ course_slug: string; phase: string; pairing_key: string | null; slot: string | null }>(
      `select r.course_slug, r.phase, r.pairing_key, a.slot
        from course_survey_private.receipts r left join course_survey_private.answers a using (slot)
        where r.course_slug in ('fictional-optional', 'fictional-paired', 'fictional-other-course')`,
    );
    const skip = rows.find(row => row.course_slug === "fictional-optional");
    expect(skip).toMatchObject({ pairing_key: null, slot: null });
    const pair = rows.filter(row => row.course_slug === "fictional-paired");
    expect(pair).toHaveLength(2);
    expect(pair[0].pairing_key).toMatch(/^[a-f0-9]{64}$/);
    expect(pair[0].pairing_key).toBe(pair[1].pairing_key);
    expect(rows.find(row => row.course_slug === "fictional-other-course")?.pairing_key)
      .not.toBe(pair[0].pairing_key);
  });

  it("rolls back the receipt if an answer insert fails and can then retry", async () => {
    await db.exec(`create function course_survey_private.synthetic_fail() returns trigger
      language plpgsql as $$ begin raise exception 'synthetic answer insert failure'; end $$;
      create trigger synthetic_fail before insert on course_survey_private.answers
      for each row execute function course_survey_private.synthetic_fail();`);
    const { submit } = fixture("fictional-rollback");
    try {
      await role("service_role", async () => expect(await submit("before")).toBe("unavailable"));
      const { rows } = await db.query("select slot from course_survey_private.receipts where course_slug = 'fictional-rollback'");
      expect(rows).toEqual([]);
    } finally { await db.exec("drop trigger synthetic_fail on course_survey_private.answers"); }
    await role("service_role", async () => expect(await submit("before")).toBe("accepted"));
  });

  it("denies client schemas, direct tables and function calls even with broad default grants", async () => {
    for (const client of ["anon", "authenticated"] as const) await role(client, async () => {
      const { submit } = fixture(`fictional-${client}`);
      expect(await submit("before")).toBe("unavailable");
      await expect(db.query("select * from course_survey_private.receipts")).rejects.toThrow(/permission denied/i);
      await expect(db.query("select * from course_survey_private.answers")).rejects.toThrow(/permission denied/i);
    });
    await role("service_role", async () => {
      await expect(db.query("select payload from course_survey_private.answers")).rejects.toThrow(/permission denied/i);
      await expect(db.query("delete from course_survey_private.receipts")).rejects.toThrow(/permission denied/i);
      await expect(db.query("update course_survey_private.receipts set disposition = 'skipped'")).rejects.toThrow(/permission denied/i);
    });
    const { rows } = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class
      where relnamespace = 'course_survey_private'::regnamespace and relname in ('receipts', 'answers')`);
    expect(rows).toEqual([{ relrowsecurity: true }, { relrowsecurity: true }]);
  });
});
