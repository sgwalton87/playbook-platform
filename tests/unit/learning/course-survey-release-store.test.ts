import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCourseSurveyReleasePublisher, createPrivateCourseSurveyReleaseProvider } from "../../../lib/money-lab/course-survey-release-store.server";

vi.mock("server-only", () => ({}));

type Reader = ReturnType<typeof createPrivateCourseSurveyReleaseProvider>;
type Query = Parameters<Reader>[0];
const db = new PGlite();
const scope = { participantKey: "synthetic-person", enrollmentId: "synthetic-enrollment",
  courseSlug: "fictional-course", revision: "revision-1" } as Parameters<Reader>[1];
const first = { courseSlug: scope.courseSlug, revision: scope.revision, audience: "grade-school" as const,
  before: { id: "fixture-before", version: 2 }, after: { id: "fixture-after", version: 3 } };
const second = { ...first, courseSlug: "another-course", audience: "retirement" as const };
const approval = { ok: true, revision: "fixture-catalog-v2", publishedCount: 2, issues: [] };
const publishEvent = { sequence: 1, releaseId: "fixture-release-1", action: "published" as const,
  coverage: approval, mappings: [first, second] };
const transaction = <T>(run: (q: Query) => Promise<T>) => db.transaction(async tx => {
  await tx.exec("set local role service_role");
  return run((sql, args) => tx.query(sql, [...args]));
});
const provider = createPrivateCourseSurveyReleaseProvider({ verifiedAudience: async () => "grade-school" });
const reader = (selection = scope) => transaction(query => provider(query, selection));

beforeAll(async () => {
  await db.exec("create role anon; create role authenticated; create role service_role;");
  for (const file of [
    "20261218182639_course_survey_private_storage.sql",
    "20261218201550_course_survey_release_store.sql",
  ]) await db.exec(readFileSync("supabase/migrations/" + file, "utf8"));
}, 15_000);
afterAll(() => db.close());

describe("private survey release inventory", () => {
  it("starts unconfigured and does not publish a rejected or mismatched preflight", async () => {
    const off = createPrivateCourseSurveyReleaseProvider();
    expect(await off(async () => { throw new Error("no connection"); }, scope)).toEqual([]);
    expect(await reader()).toEqual([]);
    expect(await createCourseSurveyReleasePublisher()(1)).toBe("unavailable");
    expect(await createCourseSurveyReleasePublisher({
      transaction, approved: async () => ({ ...publishEvent, coverage: { ...approval, publishedCount: 1 } }),
    })(1)).toBe("unavailable");
  });

  it("publishes one whole snapshot; pins revision, audience and forms; rejects unknown scopes", async () => {
    const publish = createCourseSurveyReleasePublisher({ transaction, approved: async () => publishEvent });
    expect(await publish(1)).toBe("recorded");
    expect(await publish(1)).toBe("replayed");
    expect(await reader()).toEqual([{
      releaseId: "fixture-release-1", catalogRevision: approval.revision, preflight: approval,
      mappings: [first, second].map(m => ({ courseSlug: m.courseSlug, revision: m.revision, before: m.before, after: m.after })),
    }]);
    expect(await reader({ ...scope, revision: "revision-0" })).toEqual([]);
    expect(await reader({ ...scope, courseSlug: "another-course" })).toEqual([]);
    const noAuthority = createPrivateCourseSurveyReleaseProvider({ verifiedAudience: async () => null });
    expect(await noAuthority(async () => { throw new Error("must not query"); }, scope)).toEqual([]);
  });

  it("prevents stale withdrawals and replay reactivation of a withdrawn release", async () => {
    const requestWithdrawal = (sequence: number, releaseId: string) => createCourseSurveyReleasePublisher({
      transaction, approved: async () => ({ sequence, releaseId, action: "withdrawn" }),
    })(sequence);
    expect(await requestWithdrawal(4, publishEvent.releaseId)).toBe("out-of-order");
    expect(await requestWithdrawal(2, "unrelated-release")).toBe("conflict");
    expect(await requestWithdrawal(2, publishEvent.releaseId)).toBe("recorded");
    expect(await requestWithdrawal(2, publishEvent.releaseId)).toBe("replayed");
    expect(await createCourseSurveyReleasePublisher({ transaction, approved: async () => publishEvent })(1)).toBe("replayed");
    expect(await reader()).toEqual([]);
    expect(await createCourseSurveyReleasePublisher({ transaction, approved: async () => ({
      ...publishEvent, sequence: 3,
    }) })(3)).toBe("conflict");
    expect(await createCourseSurveyReleasePublisher({ transaction, approved: async () => ({
      ...publishEvent, sequence: 3, releaseId: "fixture-release-2",
    }) })(3)).toBe("recorded");
    expect(await requestWithdrawal(4, publishEvent.releaseId)).toBe("conflict");
    expect((await reader())[0]?.releaseId).toBe("fixture-release-2");
  });

  it("keeps direct reads and writes private and rejects snapshots containing unapproved fields", async () => {
    for (const role of ["anon", "authenticated"]) {
      await expect(db.transaction(async tx => {
        await tx.exec("set local role " + role);
        await tx.query("select course_survey_private.read_survey_release($1,$2,$3)",
          [scope.courseSlug, scope.revision, "grade-school"]);
      })).rejects.toThrow(/permission denied/);
    }
    await expect(transaction(q => q("select snapshot from course_survey_private.survey_release_events", [])))
      .rejects.toThrow(/permission denied/);
    await expect(transaction(q => q("update course_survey_private.survey_release_events set action='withdrawn'", [])))
      .rejects.toThrow(/permission denied/);
    const invalid = { catalogRevision: approval.revision, publishedCount: 1,
      mappings: [{ ...first, lessonBody: "fictional should not be stored" }] };
    const written = await transaction(q => q(
      "select course_survey_private.write_survey_release(4,'fixture-release-3','published',$1::jsonb) as result",
      [JSON.stringify(invalid)]));
    expect(written.rows[0]?.result).toBe("unavailable");
  });
});
