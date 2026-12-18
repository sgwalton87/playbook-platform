import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/supabase/server";
import { createAuthenticatedCourseSurveySubmission } from "../../../lib/money-lab/authenticated-course-survey.server";
import { createStagedCourseEntry } from "../../../lib/money-lab/staged-course-entry.server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

const db = new PGlite();
const revision = "synthetic-revision-one";
const lessonKey = "first-lesson";
const body = { phase: "before", disposition: "submitted", answers: { confidence: "choice-1" } };

function signIn(learnerId = "synthetic-onboarded") {
  const profile = { data: { role: "scholar", profile_mode: null, onboarding_completed: true } };
  vi.mocked(requireUser).mockResolvedValue({ user: { id: learnerId }, supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => profile }) }) }),
  } } as unknown as Awaited<ReturnType<typeof requireUser>>);
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table fixture_course_first_content (
      learner text, slug text, revision text, primary key (learner, slug, revision)
    );
    grant select, insert on fixture_course_first_content to service_role;`);
  await db.exec(readFileSync("supabase/migrations/20261218182639_course_survey_private_storage.sql", "utf8"));
});
afterAll(() => db.close());

function fixture(courseSlug: string, afterMark?: () => Promise<void>) {
  let tail = Promise.resolve();
  // This disposable provider serializes BOTH commands behind a shared fixture lock.
  // In production this must be an authoritative database-scoped lock, not a JS queue.
  function locked<T>(run: () => Promise<T>): Promise<T> {
    const operation = tail.then(run);
    tail = operation.then(() => {}, () => {});
    return operation;
  }
  let writes = 0;
  let replays = 0;
  const entry = createStagedCourseEntry({
    withLockedEntry({ learnerId }, run) {
      return locked(() => db.transaction(async tx => {
        await tx.exec("set local role service_role");
        return run({
          learnerId, courseSlug, revision, status: "published", enrollment: "active",
          title: "Synthetic Money Lab", lessons: [
            { key: lessonKey, title: "First steps", content: "Must not leak in metadata" },
          ] as unknown as readonly { key: string; title: string }[],
        }, {
          readLesson: async () => ({ revision, lessonKey, content: "Synthetic first lesson body" }),
          async recordFirstContentIntent() {
            await tx.query(`insert into fixture_course_first_content values ($1,$2,$3)
              on conflict do nothing`, [learnerId, courseSlug, revision]);
            await afterMark?.();
            return true;
          },
        });
      }));
    },
  });
  const survey = createAuthenticatedCourseSurveySubmission({
    fingerprintKey: new Uint8Array(32).fill(1),
    validateAnswers: (_definition, answers) => Object.keys(answers).every(key => key === "confidence"),
    withLockedSnapshot({ learnerId }, write) {
      return locked(() => db.transaction(async tx => {
        await tx.exec("set local role service_role");
        const { rows } = await tx.query(
          "select 1 from fixture_course_first_content where learner=$1 and slug=$2 and revision=$3",
          [learnerId, courseSlug, revision],
        );
        return write({
          learnerId, courseSlug, publishedRevision: revision, enrollment: "active",
          mapping: { revision, before: { id: "baseline", version: 1 }, after: { id: "after", version: 1 } },
          timing: { revision, state: rows.length ? "started" : "verified-before-first-content" },
        }, (sql, args) => {
          if (sql.includes("store_once")) writes++;
          if (sql.includes("receipts where slot")) replays++;
          return tx.query<{ kind: unknown; fingerprint: unknown }>(sql, [...args]);
        });
      }));
    },
  });
  const open = (expectedRevision = revision) => entry(courseSlug, { kind: "lesson", expectedRevision, lessonKey });
  const counts = () => ({ writes, replays });
  return { entry, open, survey: (request: unknown = body) => survey(courseSlug, request), counts };
}

async function receiptCount(slug: string) {
  const result = await db.query<{ n: number }>(
    "select count(*)::int as n from course_survey_private.receipts where course_slug=$1", [slug],
  );
  return result.rows[0].n;
}

describe("staged course entry and baseline replay", () => {
  it("strips unauthorized metadata, stays dormant unbound, and never delivers a stale revision", async () => {
    signIn();
    const slug = "synthetic-metadata";
    const { entry, open } = fixture(slug);
    expect(await createStagedCourseEntry()(slug, { kind: "metadata" })).toEqual({ kind: "unavailable" });
    expect(await entry(slug, { kind: "metadata" })).toEqual({
      kind: "metadata", courseSlug: slug, revision, title: "Synthetic Money Lab",
      lessons: [{ key: lessonKey, title: "First steps" }],
    });
    expect(await open("old")).toEqual({ kind: "stale-revision" });
    expect(await entry(slug, { kind: "lesson", lessonKey: "unlisted", expectedRevision: revision }))
      .toEqual({ kind: "unavailable" });
    const { rows } = await db.query("select * from fixture_course_first_content where slug=$1", [slug]);
    expect(rows).toEqual([]);
  });

  it("acknowledges the same receipt after lost acknowledgment and lesson entry; no extra writes", async () => {
    signIn();
    const slug = "synthetic-lost-acknowledgment";
    const { survey, open, counts } = fixture(slug);
    const lost = survey().then(result => {
      expect(result).toBe("accepted");
      throw new Error("Synthetic transport acknowledgment lost after commit");
    });
    await expect(lost).rejects.toThrow("acknowledgment lost");
    expect(await open()).toMatchObject({ kind: "lesson", revision, content: "Synthetic first lesson body" });
    expect(await survey()).toBe("replayed");
    expect(await survey({ ...body, answers: { confidence: "choice-2" } })).toBe("conflict");
    expect(counts()).toEqual({ writes: 1, replays: 2 });
    expect(await receiptCount(slug)).toBe(1);
    const { rows } = await db.query(`select a.payload from course_survey_private.answers a
      join course_survey_private.receipts r using (slot) where r.course_slug=$1`, [slug]);
    expect(rows).toEqual([{ payload: { confidence: "choice-1" } }]);
  });

  it("lets content win a two-tab race without any survey submission and never inserts a late baseline", async () => {
    signIn();
    const slug = "synthetic-content-first";
    let signalMark = () => {};
    let allowCommit = () => {};
    const marked = new Promise<void>(resolve => { signalMark = resolve; });
    const release = new Promise<void>(resolve => { allowCommit = resolve; });
    const { survey, open, counts } = fixture(slug, async () => { signalMark(); await release; });
    const lessonPromise = open();
    await marked;
    const latePromise = survey();
    allowCommit();
    const [lesson, late] = await Promise.all([lessonPromise, latePromise]);
    expect(lesson).toMatchObject({ kind: "lesson", revision });
    expect(late).toBe("unavailable");
    expect(counts()).toEqual({ writes: 0, replays: 1 });
    expect(await receiptCount(slug)).toBe(0);
  });

  it("cannot acknowledge an existing receipt to another learner without their own exact receipt", async () => {
    const slug = "synthetic-two-learners";
    const { survey, open, counts } = fixture(slug);
    signIn("synthetic-owner");
    expect(await survey()).toBe("accepted");
    signIn("unrelated-synthetic-learner");
    expect(await open()).toMatchObject({ kind: "lesson" });
    expect(await survey()).toBe("unavailable");
    expect(counts()).toEqual({ writes: 1, replays: 1 });
    expect(await receiptCount(slug)).toBe(1);
  });

  it("does not release new content when the staged provider cannot commit", async () => {
    signIn();
    const slug = "synthetic-marker-failure";
    const noCommit = createStagedCourseEntry({
      async withLockedEntry({ learnerId }, run) {
        await run({ learnerId, courseSlug: slug, revision, status: "published", enrollment: "active",
          title: "Synthetic", lessons: [{ key: lessonKey, title: "First steps" }] }, {
          readLesson: async () => ({ revision, lessonKey, content: "Not released" }),
          recordFirstContentIntent: async () => true,
        });
        throw new Error("Synthetic transaction commit failure");
      },
    });
    expect(await noCommit(slug, { kind: "lesson", lessonKey, expectedRevision: revision }))
      .toEqual({ kind: "unavailable" });
  });
});
