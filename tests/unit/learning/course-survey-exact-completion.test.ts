import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCourseSurveyExactCompletionProof } from "../../../lib/money-lab/course-survey-exact-completion.server";
import { createPostgresCourseSurveyWriter } from "../../../lib/money-lab/course-survey-postgres.server";

vi.mock("server-only", () => ({}));

type ProofPort = ReturnType<typeof createCourseSurveyExactCompletionProof>;
type Scope = Parameters<ProofPort["record"]>[0];
type Snapshot = NonNullable<Parameters<ProofPort["record"]>[1]>;
const db = new PGlite();
const key = new Uint8Array(32).fill(12);

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    alter default privileges grant all on tables to anon, authenticated, service_role;
    alter default privileges grant execute on functions to anon, authenticated, service_role;`);
  for (const path of [
    "supabase/migrations/20261218182639_course_survey_private_storage.sql",
    "supabase/migrations/20261218190133_course_survey_first_content_boundary.sql",
    "supabase/migrations/20261218192342_course_survey_exact_revision_completion.sql",
  ]) await db.exec(readFileSync(path, "utf8"));
}, 30_000);
afterAll(() => db.close());

function fixture(courseSlug: string) {
  const scope: Scope = { participantKey: "fictional-learner", enrollmentId: "fictional-enrollment",
    courseSlug, revision: "fixture-current-revision" };
  const snapshot: Snapshot = {
    enrollment: { ...scope, status: "active" },
    manifest: {
      courseSlug, revision: scope.revision, digest: "a".repeat(64), status: "published",
      modules: [
        { key: "required-1", required: true }, { key: "required-2", required: true },
        { key: "optional-enrichment", required: false },
      ],
    },
    evidence: [
      { ...scope, moduleKey: "required-1", eventId: "verified-event-1", state: "verified-completed" },
      { ...scope, moduleKey: "required-2", eventId: "verified-event-2", state: "verified-completed" },
    ],
  };
  const query = vi.fn((sql: string, args: readonly string[]) => db.query<{ result: unknown }>(sql, [...args]));
  return { scope, snapshot, query, proof: createCourseSurveyExactCompletionProof({
    fingerprintKey: key, queryInSameTransaction: query,
  }) };
}

async function role<T>(who: "service_role" | "authenticated" | "anon", run: () => Promise<T>) {
  await db.exec(`set role ${who}`);
  try { return await run(); }
  finally { await db.exec("reset role"); }
}

describe("exact-revision after-survey completion evidence", () => {
  it("keeps projection unbound and does not create missing proof on read", async () => {
    const { proof, scope, snapshot } = fixture("no-proof");
    expect(await createCourseSurveyExactCompletionProof().record(scope, snapshot)).toBe("unverified");
    await db.transaction(async tx => {
      await tx.exec("set transaction read only; set local role service_role;");
      const read = createCourseSurveyExactCompletionProof({ fingerprintKey: key,
        queryInSameTransaction: (sql, args) => tx.query<{ result: unknown }>(sql, [...args]) });
      expect(await read.project(scope, snapshot)).toEqual({ kind: "unverified" });
    });
    expect(await role("service_role", () => proof.project(scope, snapshot))).toEqual({ kind: "unverified" });
    const result = await db.query("select before_slot from course_survey_private.first_content_boundaries where course_slug='no-proof'");
    expect(result.rows).toEqual([]);
  });

  it("requires all exact current required modules; optional, duplicate and foreign facts do not substitute", async () => {
    const { proof, query, scope, snapshot } = fixture("proof-control");
    const [first, second] = snapshot.evidence ?? [];
    const optional = { ...second, moduleKey: "optional-enrichment" };
    const invalid: Snapshot[] = [
      { ...snapshot, evidence: null },
      { ...snapshot, evidence: [first] },
      { ...snapshot, evidence: [first, optional] },
      { ...snapshot, evidence: [first, second, second] },
      { ...snapshot, evidence: [first, { ...second, eventId: first.eventId }] },
      { ...snapshot, evidence: [first, { ...second, revision: "other" }] },
      { ...snapshot, evidence: [first, { ...second, courseSlug: "other" }] },
      { ...snapshot, evidence: [first, { ...second, participantKey: "other" }] },
      { ...snapshot, evidence: [first, { ...second, enrollmentId: "other" }] },
      { ...snapshot, manifest: { ...snapshot.manifest, revision: "other" } },
      { ...snapshot, enrollment: { ...snapshot.enrollment, status: "unknown" } },
      { ...snapshot, enrollment: { ...snapshot.enrollment, status: "inactive" } },
      { ...snapshot, manifest: { ...snapshot.manifest, status: "unpublished" } },
      { ...snapshot, manifest: { ...snapshot.manifest, modules: [{ key: "optional-enrichment", required: false }] }, evidence: [optional] },
      { ...snapshot, manifest: { ...snapshot.manifest, modules: [...snapshot.manifest.modules, snapshot.manifest.modules[0]] } },
      ...(["revoked", "stale", "unknown", "started"] as const)
        .map(state => ({ ...snapshot, evidence: [first, { ...second, state }] })),
    ];
    for (const candidate of invalid) {
      expect(await proof.record(scope, candidate)).toBe("unverified");
      expect(await proof.project(scope, candidate)).toEqual({ kind: "unverified" });
    }
    expect(query).not.toHaveBeenCalled();
  });

  it("is immutable across event order, replays prior scope and fails closed when proof no longer matches", async () => {
    const { proof, scope, snapshot } = fixture("proof-idempotent");
    const [first, second] = snapshot.evidence ?? [];
    await role("service_role", async () => {
      expect(await proof.record(scope, snapshot)).toBe("recorded");
      expect(await proof.record(scope, { ...snapshot, evidence: [second, first] })).toBe("replayed");
      expect(await proof.project(scope, snapshot)).toEqual({ kind: "verified-completed", revision: scope.revision });
      const changed = { ...snapshot, evidence: [first, { ...second, eventId: "replacement-event" }] };
      expect(await proof.record(scope, changed)).toBe("conflict");
      expect(await proof.project(scope, changed)).toEqual({ kind: "unverified" });
      const currentRevoked = { ...snapshot, evidence: [first, { ...second, state: "revoked" as const }] };
      expect(await proof.project(scope, currentRevoked)).toEqual({ kind: "unverified" });
      expect(await proof.project(scope, snapshot)).toEqual({ kind: "verified-completed", revision: scope.revision });
    });
    const { rows } = await db.query("select proof_fingerprint from course_survey_private.exact_completion_proofs");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ proof_fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) });
  });

  it("makes an after survey available without a baseline or first-content marker; blocks a new baseline", async () => {
    const { proof, scope, snapshot } = fixture("after-no-baseline");
    await role("service_role", async () => {
      expect(await proof.record(scope, snapshot)).toBe("recorded");
      const writer = createPostgresCourseSurveyWriter({
        fingerprintKey: key,
        authorize: async ({ phase }) => {
          if ((await proof.project(scope, snapshot)).kind !== "verified-completed") return null;
          return { ...scope, phase, survey: { id: "fictional-survey", version: 1 } };
        },
        validateAnswers: () => true,
      }, (sql, args) => db.query<{ kind: unknown; fingerprint: unknown }>(sql, [...args]));
      const response = { courseSlug: scope.courseSlug, revision: scope.revision, survey: { id: "fictional-survey", version: 1 },
        disposition: "submitted", answers: { confidence: "choice-1" } };
      expect(await writer({ ...response, phase: "before" })).toBe("unavailable");
      expect(await writer({ ...response, phase: "after" })).toBe("accepted");
    });
    const { rows } = await db.query("select phase from course_survey_private.receipts where course_slug=$1", [scope.courseSlug]);
    expect(rows).toEqual([{ phase: "after" }]);
    const { rows: marks } = await db.query("select before_slot from course_survey_private.first_content_intents");
    expect(marks).toEqual([]);
  });

  it("allows no direct client role access and no mutating the stored proof", async () => {
    const { proof, scope, snapshot } = fixture("proof-role");
    for (const client of ["anon", "authenticated"] as const) await role(client, async () => {
      expect(await proof.record(scope, snapshot)).toBe("unverified");
      expect(await proof.project(scope, snapshot)).toEqual({ kind: "unverified" });
      await expect(db.query("select * from course_survey_private.exact_completion_proofs")).rejects.toThrow(/permission denied/i);
    });
    await role("service_role", async () => {
      expect(await proof.record(scope, snapshot)).toBe("recorded");
      await expect(db.query("delete from course_survey_private.exact_completion_proofs")).rejects.toThrow(/permission denied/i);
      await expect(db.query("update course_survey_private.exact_completion_proofs set proof_fingerprint=repeat('a',64)"))
        .rejects.toThrow(/permission denied/i);
    });
  });
});
