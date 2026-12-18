import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/supabase/server";
import { createCourseSurveyApplication } from "../../../lib/money-lab/course-survey-application.server";
import { createCourseSurveyReleasePublisher, createPrivateCourseSurveyReleaseProvider } from "../../../lib/money-lab/course-survey-release-store.server";
import { createCourseSurveyRehearsal } from "../../../lib/money-lab/course-survey-rehearsal.server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

type Binding = NonNullable<Parameters<typeof createCourseSurveyRehearsal>[0]>;
const db = new PGlite();
const learner = "synthetic-owner";
const revision = "fixture-published-revision";
const before = { phase: "before", disposition: "submitted", answers: { focus: "choice-1" } };
const after = { phase: "after", disposition: "submitted", answers: { focus: "choice-2" } };
const bodyFor = (key: string) => `Fictional content for ${key}`;
const moduleKeys = ["required-one", "required-two"];
const trace: string[] = [];
const auditedQuery = (sql: string, args: readonly (string | number | null)[]) => db.query(sql, [...args]);

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema fictional_authority;
    create table fictional_authority.fixture (
      kind text, scope_key text, value jsonb, primary key(kind,scope_key)
    );
    grant usage on schema fictional_authority to service_role;
    grant select on fictional_authority.fixture to service_role;`);
  for (const path of [
    "supabase/migrations/20261218182639_course_survey_private_storage.sql",
    "supabase/migrations/20261218190133_course_survey_first_content_boundary.sql",
    "supabase/migrations/20261218192342_course_survey_exact_revision_completion.sql",
    "supabase/migrations/20261218193234_course_survey_immutable_publication_manifest.sql",
    "supabase/migrations/20261218194553_course_survey_pinned_module_events.sql",
    "supabase/migrations/20261218201550_course_survey_release_store.sql",
  ]) await db.exec(readFileSync(path, "utf8"));
}, 30_000);
afterAll(() => db.close());

function signIn(id = learner) {
  vi.mocked(requireUser).mockResolvedValue({ user: { id }, supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () =>
      ({ data: { role: "scholar", profile_mode: null, onboarding_completed: true } }) }) }) }),
  } } as unknown as Awaited<ReturnType<typeof requireUser>>);
}

async function seed(kind: string, name: string, value: unknown) {
  await db.query(`insert into fictional_authority.fixture values ($1,$2,$3::jsonb)
    on conflict(kind,scope_key) do update set value=excluded.value`, [kind, name, JSON.stringify(value)]);
}

async function get<T>(query: Parameters<Binding["currentEnrollment"]>[0], kind: string, name: string): Promise<T | null> {
  const { rows } = await query("select value from fictional_authority.fixture where kind=$1 and scope_key=$2", [kind, name]);
  return rows[0]?.value as T ?? null;
}
const binding: Binding = {
  fingerprintKey: new Uint8Array(32).fill(3),
  transaction: run => db.transaction(async tx => {
    await tx.exec("set local role service_role");
    return run((sql, args) => {
      trace.push(sql);
      return tx.query<Record<string, unknown>>(sql, [...args]);
    });
  }),
  currentEnrollment: (query, target) => get(query, "enrollment", `${target.learnerId}:${target.courseSlug}`),
  surveyMapping: (query, scope) => get(query, "mapping", scope.courseSlug),
  approvedPublication: (query, selection) => get(query, "publication", `${selection.courseSlug}:${selection.sequence}`),
  verifiedModuleEvent: (query, sourceEventId) => get(query, "verified-event", sourceEventId),
  readLesson: (query, scope, lessonKey) => get(query, "lesson", `${scope.courseSlug}:${scope.revision}:${lessonKey}`),
  validateAnswers: (survey, answers) => ["fixture-before", "fixture-after"].includes(survey.id)
    && Object.entries(answers).every(([k, v]) => k === "focus" && /^choice-[12]$/.test(v)),
};
const rehearsal = createCourseSurveyRehearsal(binding);

function enrollment(courseSlug: string, id = learner, pinnedRevision = revision, known = true) {
  return { participantKey: id, courseSlug, revision: pinnedRevision,
    enrollmentId: `enrollment-${courseSlug}-${id}`, status: "active",
    entryCoverage: known ? "verified-since-enrollment" : "unknown" };
}
async function setup(courseSlug: string, known = true) {
  await seed("enrollment", `${learner}:${courseSlug}`, enrollment(courseSlug, learner, revision, known));
  await seed("mapping", courseSlug, { revision, before: { id: "fixture-before", version: 1 }, after: { id: "fixture-after", version: 1 } });
  await setupPublication(courseSlug, revision, 1);
}
async function setupPublication(courseSlug: string, pinnedRevision: string, sequence: number) {
  await seed("publication", `${courseSlug}:${sequence}`, { courseSlug, revision: pinnedRevision, sequence, action: "published",
    title: "Synthetic College Readiness", modules: moduleKeys.map(key => ({
      key, title: key, required: true, contentDigest: createHash("sha256").update(bodyFor(key)).digest("hex"),
    })) });
  for (const key of moduleKeys) {
    await seed("lesson", `${courseSlug}:${pinnedRevision}:${key}`, { revision: pinnedRevision, lessonKey: key, content: bodyFor(key) });
  }
  expect(await rehearsal.publish(courseSlug, sequence)).toBe("recorded");
}
async function event(courseSlug: string, moduleKey: string, sequence = 1, kind = "verified-completed") {
  const sourceEventId = `${courseSlug}-${moduleKey}-${sequence}`;
  await seed("verified-event",sourceEventId,{ scope: enrollment(courseSlug), moduleKey, sequence,
    sourceEventId, verification: "authoritative", kind });
  return rehearsal.consumeVerifiedModuleEvent(sourceEventId);
}
const open = (course: string, expectedRevision = revision) =>
  rehearsal.entry(course, { kind: "lesson", lessonKey: moduleKeys[0], expectedRevision });
async function dispositions(course: string) {
  return (await auditedQuery(`select r.phase,r.disposition,(a.slot is not null) as has_answer
    from course_survey_private.receipts r left join course_survey_private.answers a using (slot)
    where r.course_slug=$1 order by r.phase`, [course])).rows;
}

describe("synthetic end-to-end course survey rehearsal", () => {
  it("runs before → pinned delivery → required events → after using database-backed fixtures", async () => {
    signIn();
    const course = "integrated-positive";
    await setup(course);
    expect(await rehearsal.entry(course, { kind: "metadata" })).toEqual({
      kind: "metadata", courseSlug: course, revision, title: "Synthetic College Readiness",
      lessons: moduleKeys.map(key => ({ key, title: key })),
    });
    expect(await rehearsal.survey(course, after)).toBe("unavailable");
    expect(await rehearsal.survey(course, before)).toBe("accepted");
    expect(await open(course)).toMatchObject({ kind: "lesson", revision, content: bodyFor(moduleKeys[0]) });
    expect(await rehearsal.survey(course, before)).toBe("replayed");
    expect(await event(course, moduleKeys[0])).toEqual({ event: "recorded", completion: "unverified" });
    expect(await rehearsal.survey(course, after)).toBe("unavailable");
    expect(await event(course, moduleKeys[1])).toEqual({ event: "recorded", completion: "recorded" });
    expect(await rehearsal.survey(course, after)).toBe("accepted");
    expect(await rehearsal.survey(course, after)).toBe("replayed");
    expect(await dispositions(course)).toEqual([
      { phase: "after", disposition: "submitted", has_answer: true },
      { phase: "before", disposition: "submitted", has_answer: true },
    ]);
  });

  it.each([false, true])("lets the learner continue and take after feedback with skip = %s", async skip => {
    signIn();
    const course = skip ? "integrated-skip" : "integrated-no-baseline";
    await setup(course);
    if (skip) expect(await rehearsal.survey(course, { phase: "before", disposition: "skipped" })).toBe("accepted");
    expect(await open(course)).toMatchObject({ kind: "lesson" });
    expect(await rehearsal.survey(course, before)).toBe(skip ? "conflict" : "unavailable");
    expect(await event(course, moduleKeys[0])).toEqual({ event: "recorded", completion: "unverified" });
    expect(await event(course, moduleKeys[1])).toEqual({ event: "recorded", completion: "recorded" });
    expect(await rehearsal.survey(course, after)).toBe("accepted");
    expect(await dispositions(course)).toEqual([
      { phase: "after", disposition: "submitted", has_answer: true },
      ...(skip ? [{ phase: "before", disposition: "skipped", has_answer: false }] : []),
    ]);
  });

  it("denies digest drift, wrong learner/revision, unknown entry and revoked evidence without any award path", async () => {
    signIn();
    const course = "integrated-guard";
    await setup(course, false);
    expect(await rehearsal.survey(course, before)).toBe("unavailable");
    expect(await open(course, "wrong-revision")).toEqual({ kind: "stale-revision" });
    await seed("lesson", `${course}:${revision}:${moduleKeys[0]}`, {
      revision, lessonKey: moduleKeys[0], content: "Fictional corrupted content",
    });
    expect(await open(course)).toEqual({ kind: "unavailable" });
    const noMarker = await auditedQuery(`select i.before_slot from course_survey_private.first_content_intents i
      join course_survey_private.first_content_boundaries b using (before_slot) where b.course_slug=$1`, [course]);
    expect(noMarker.rows).toEqual([]);
    signIn("unrelated-learner");
    expect(await rehearsal.entry(course, { kind: "metadata" })).toEqual({ kind: "unavailable" });
    expect(await rehearsal.survey(course, after)).toBe("unavailable");
    expect(await dispositions(course)).toEqual([]);
    signIn();
    expect(await event(course, moduleKeys[0])).toMatchObject({ event: "recorded" });
    expect(await event(course, moduleKeys[1])).toEqual({ event: "recorded", completion: "recorded" });
    expect(await event(course, moduleKeys[1], 2, "revoked")).toEqual({ event: "recorded", completion: "unverified" });
    expect(await rehearsal.survey(course, after)).toBe("unavailable");
    await setupPublication(course, "new-published-revision", 2);
    expect(await event(course, moduleKeys[0])).toMatchObject({ event: "unavailable" });
    expect(await open(course)).toEqual({ kind: "unavailable" });
    expect(trace.some(sql => /complete_learning_module|learning_credentials|achievement_badges|learning_module_progress/.test(sql))).toBe(false);
  });

  it("does not call auth or private data with an unbound instance", async () => {
    const unattached = createCourseSurveyRehearsal();
    vi.mocked(requireUser).mockClear();
    expect(await unattached.entry("unused", { kind: "metadata" })).toEqual({ kind: "unavailable" });
    expect(await unattached.survey("unused", before)).toBe("unavailable");
    expect(await unattached.publish("unused", 1)).toBe("unavailable");
    expect(await unattached.consumeVerifiedModuleEvent("unused")).toEqual({ event: "unavailable", completion: "unverified" });
    expect(requireUser).not.toHaveBeenCalled();
  });
});

describe("default-unbound application disclosure and current coverage", () => {
  function app(courseSlug: string, releaseId = "approved-release-one", ambiguous = false,
    store?: ReturnType<typeof createPrivateCourseSurveyReleaseProvider>) {
    const mapping = { courseSlug, revision, before: { id: "fixture-before", version: 1 }, after: { id: "fixture-after", version: 1 } };
    return createCourseSurveyApplication({
      rehearsal: binding,
      coveredReleases: store ?? (async () => [{
        releaseId, catalogRevision: "catalog-current",
        preflight: { ok: true, revision: "catalog-current", publishedCount: ambiguous ? 2 : 1, issues: [] },
        mappings: ambiguous ? [mapping, mapping] : [mapping],
      }]),
      catalog: {
        lookup: (survey, version) => ({
          id: survey, version, title: "Synthetic optional survey",
          phase: survey === "fixture-before" ? "baseline" : "post",
          questions: [{ id: "focus", prompt: "Synthetic confidence?", kind: "dropdown", required: false,
            choices: [{ id: "choice-1", label: "Ready", internal: "do-not-disclose" }] }],
        }),
        validateAnswers: binding.validateAnswers,
      },
    });
  }

  it("offers only whitelisted questions, binds the token to current release/learner, and hides answered phases", async () => {
    signIn();
    const course = "application-disclosure";
    await setup(course);
    const current = app(course);
    const offer = await current.offer(course);
    expect(offer).toEqual({
      phase: "before", optional: true, title: "Synthetic optional survey", offerToken: expect.stringMatching(/^[a-f0-9]{64}$/),
      questions: [{ id: "focus", prompt: "Synthetic confidence?", type: "dropdown", choices: [{ id: "choice-1", label: "Ready" }] }],
    });
    if (!offer) throw new Error("Missing synthetic offer");
    const body = { ...before, offerToken: offer.offerToken };
    expect(await app(course, "changed-release").submit(course, body)).toBe("unavailable");
    expect(await current.submit(course, { ...body, revision })).toBe("unavailable");
    signIn("unrelated-learner");
    expect(await current.offer(course)).toBeNull();
    expect(await current.submit(course, body)).toBe("unavailable");
    signIn();
    expect(await current.submit(course, body)).toBe("saved");
    expect(await current.offer(course)).toBeNull();
    expect(await current.lesson(course, moduleKeys[0], revision)).toMatchObject({ kind: "lesson" });
    expect(await current.submit(course, body)).toBe("saved");
    expect(await event(course, moduleKeys[0])).toMatchObject({ completion: "unverified" });
    expect(await current.offer(course)).toBeNull();
    expect(await event(course, moduleKeys[1])).toMatchObject({ completion: "recorded" });
    const feedback = await current.offer(course);
    expect(feedback?.phase).toBe("after");
    if (!feedback) throw new Error("Missing synthetic feedback");
    expect(await current.submit(course, { ...after, offerToken: feedback.offerToken })).toBe("saved");
    expect(await current.offer(course)).toBeNull();
  });

  it("uses the private release inventory at the app offer surface, then withdraws without blocking lessons", async () => {
    signIn();
    const course = "application-durable-coverage";
    await setup(course);
    const publish = createCourseSurveyReleasePublisher({
      transaction: binding.transaction,
      approved: async sequence => sequence === 1 ? {
        sequence, releaseId: "stored-release", action: "published",
        coverage: { ok: true, revision: "fixture-catalog", publishedCount: 1, issues: [] },
        mappings: [{ courseSlug: course, revision, audience: "adult",
          before: { id: "fixture-before", version: 1 }, after: { id: "fixture-after", version: 1 } }],
      } : { sequence, releaseId: "stored-release", action: "withdrawn" },
    });
    const store = createPrivateCourseSurveyReleaseProvider({ verifiedAudience: async () => "adult" });
    const current = app(course, undefined, false, store);
    expect(await current.offer(course)).toBeNull();
    expect(await publish(1)).toBe("recorded");
    const offer = await current.offer(course);
    if (!offer) throw new Error("Missing synthetic stored-release offer");
    expect(offer.phase).toBe("before");
    expect(await publish(2)).toBe("recorded");
    expect(await current.submit(course, { ...before, offerToken: offer.offerToken })).toBe("unavailable");
    expect(await current.offer(course)).toBeNull();
    expect(await current.lesson(course, moduleKeys[0], revision)).toMatchObject({ kind: "lesson" });
    expect(await dispositions(course)).toEqual([]);
  });

  it("treats missing or ambiguous coverage neutrally without blocking course metadata or lesson delivery", async () => {
    signIn();
    const course = "application-ambiguous";
    await setup(course);
    const ambiguous = app(course, "approved-release-one", true);
    expect(await ambiguous.offer(course)).toBeNull();
    expect(await ambiguous.entry(course)).toMatchObject({ kind: "metadata" });
    expect(await ambiguous.lesson(course, moduleKeys[0], revision)).toMatchObject({ kind: "lesson" });
    expect(await dispositions(course)).toEqual([]);
    const unbound = createCourseSurveyApplication();
    vi.mocked(requireUser).mockClear();
    expect(await unbound.offer(course)).toBeNull();
    expect(await unbound.submit(course, { ...before, offerToken: "a".repeat(64) })).toBe("unavailable");
    expect(requireUser).not.toHaveBeenCalled();
  });
});
