import { describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/supabase/server";
import { createAuthenticatedCourseSurveySubmission } from "../../../lib/money-lab/authenticated-course-survey.server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

type Binding = NonNullable<Parameters<typeof createAuthenticatedCourseSurveySubmission>[0]>;
type Locked = Parameters<Binding["withLockedSnapshot"]>[1];
type Snapshot = Parameters<Locked>[0];
const session = vi.mocked(requireUser);
const learnerId = "synthetic-authenticated-learner";
const slug = "fictional-course";
const revision = "revision-3";
const before = { id: "approved-baseline", version: 2 };
const after = { id: "approved-feedback", version: 1 };

function signIn(role = "scholar", anonymous = false) {
  const maybeSingle = vi.fn().mockResolvedValue({ data: { role, profile_mode: null, onboarding_completed: true } });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  session.mockResolvedValue({ user: { id: learnerId, is_anonymous: anonymous },
    supabase: { from: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) }) },
  } as unknown as Awaited<ReturnType<typeof requireUser>>);
  return eq;
}

function fixture(overrides: Partial<Snapshot> = {}) {
  const query = vi.fn<Parameters<Locked>[1]>().mockResolvedValue({ rows: [{ kind: "inserted", fingerprint: null }] });
  const snapshot: Snapshot = {
    learnerId, courseSlug: slug, publishedRevision: revision, enrollment: "active",
    mapping: { revision, before, after },
    timing: { revision, state: "verified-before-first-content" }, ...overrides,
  };
  const withLockedSnapshot = vi.fn<Binding["withLockedSnapshot"]>(
    async (_target, callback) => callback(snapshot, query),
  );
  const run = createAuthenticatedCourseSurveySubmission({
    fingerprintKey: new Uint8Array(32).fill(8), withLockedSnapshot,
    validateAnswers: (_survey, answers) => Object.keys(answers).every(key => key === "confidence"),
  });
  return { run, query, withLockedSnapshot };
}

describe("authenticated optional course survey handoff", () => {
  it("is dormant with no verified backend binding", async () => {
    session.mockClear();
    expect(await createAuthenticatedCourseSurveySubmission()(slug, { phase: "before", disposition: "skipped" })).toBe("unavailable");
    expect(session).not.toHaveBeenCalled();
  });

  it("derives real learner authority before opening a server-provided transaction and never forwards raw identity", async () => {
    const eq = signIn();
    const { run, query, withLockedSnapshot } = fixture();
    expect(await run(slug, { phase: "before", disposition: "submitted", answers: { confidence: "choice-1" } })).toBe("accepted");
    expect(eq).toHaveBeenCalledWith("id", learnerId);
    expect(withLockedSnapshot.mock.calls[0][0]).toEqual({ learnerId, courseSlug: slug });
    const [, parameters] = query.mock.calls[0];
    expect(parameters.slice(2, 8)).toEqual([slug, revision, "before", before.id, before.version, "submitted"]);
    expect(parameters).not.toContain(learnerId);
    expect(parameters[1]).toBeNull();
  });

  it("does not access storage for made-up caller authority fields or anonymous/non-learner accounts", async () => {
    signIn();
    const { run, query, withLockedSnapshot } = fixture();
    for (const extra of [{ enrollment: "active" }, { learnerId }, { revision }, { timing: "verified-completed" }, { survey: after }]) {
      expect(await run(slug, { phase: "before", disposition: "skipped", ...extra })).toBe("invalid");
    }
    signIn("scholar", true);
    expect(await run(slug, { phase: "before", disposition: "skipped" })).toBe("unavailable");
    signIn("educator");
    expect(await run(slug, { phase: "before", disposition: "skipped" })).toBe("unavailable");
    expect(withLockedSnapshot).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects missing and contradictory timing, mapping, enrollment and participant scope", async () => {
    signIn();
    for (const overrides of [
      { timing: { revision, state: "unknown" } },
      { timing: { revision: "old", state: "verified-before-first-content" } },
      { mapping: { revision: "old", before, after } },
      { learnerId: "other-learner" },
      { courseSlug: "other-course" },
      { enrollment: "unknown" },
    ] satisfies Partial<Snapshot>[]) {
      const { run, query } = fixture(overrides);
      expect(await run(slug, { phase: "before", disposition: "skipped" })).toBe("unavailable");
      expect(query).not.toHaveBeenCalled();
    }
  });

  it.each(["started", "verified-completed"] as const)("does not write a baseline in %s state", async (state) => {
    signIn();
    const { run, query } = fixture({ timing: { revision, state } });
    query.mockResolvedValue({ rows: [] });
    expect(await run(slug, { phase: "before", disposition: "skipped" })).toBe("unavailable");
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("receipts where slot"), [expect.any(String)]);
  });

  it("requires verified completion for after; never requires a baseline", async () => {
    signIn();
    const incomplete = fixture();
    expect(await incomplete.run(slug, { phase: "after", disposition: "skipped" })).toBe("unavailable");
    expect(incomplete.query).not.toHaveBeenCalled();
    const { run, query } = fixture({ timing: { revision, state: "verified-completed" } });
    expect(await run(slug, { phase: "after", disposition: "skipped" })).toBe("accepted");
    const [, parameters] = query.mock.calls[0];
    expect(parameters.slice(2, 8)).toEqual([slug, revision, "after", after.id, after.version, "skipped"]);
    expect(parameters[9]).toBeNull();
  });
});
