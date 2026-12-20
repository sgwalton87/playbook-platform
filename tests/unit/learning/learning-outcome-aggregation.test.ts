import { describe, expect, it } from "vitest";
import { summarizePlaybookLearningOutcomes as summarize } from "../../../lib/money-lab/learning-outcome-aggregation";

type Cohort = NonNullable<Parameters<typeof summarize>[0]>;
type Row = Cohort["enrollments"][number];
const scope = { course: "synthetic-money-lab", revision: "revision-1", fixedCohort: "one-approved-cohort" };
const before = { instrumentId: "baseline", version: 1 };
const after = { instrumentId: "feedback", version: 2 };
const concept = { question: "confidence", promptDigest: "a".repeat(64), contextDigest: "b".repeat(64),
  options: [{ key: "low", wordingDigest: "1".repeat(64), rank: 1 },
    { key: "high", wordingDigest: "2".repeat(64), rank: 2 },
    { key: "prefer-not", wordingDigest: "3".repeat(64), rank: null }] };
const plan = { purpose: "course-learning-evaluation" as const, scope, minimumCellSize: 10,
  before: { ...before, ...concept }, after: { ...after, ...concept } };
function group(prefix: string, override: Partial<Row> = {}, n = 10) {
  return Array.from({ length: n }, (_, i): Row => ({
    ...scope, cohortSlot: `internal-slot-${prefix}-${i}`, completion: "verified",
    pairing: "allowed-for-current-purpose", before: { ...before, state: "verified", timing: "before-first-content", optionKey: "low" },
    after: { ...after, state: "verified", timing: "after-confirmed-completion", optionKey: "high" }, feedback: "useful", ...override,
  }));
}

describe("private Playbook outcomes", () => {
  it("separates reach, feedback and paired outcomes with explicit practical denominators", () => {
    const enrollments = [
      ...group("higher"),
      ...group("same", { after: { ...after, state: "verified", timing: "after-confirmed-completion", optionKey: "low" } }),
      ...group("lower", { before: { ...before, state: "verified", timing: "before-first-content", optionKey: "high" },
        after: { ...after, state: "verified", timing: "after-confirmed-completion", optionKey: "low" }, feedback: "not-yet-useful" }),
      ...group("blank", { after: { ...after, state: "verified", timing: "after-confirmed-completion", optionKey: "prefer-not" } }),
      ...group("denied", { pairing: "unavailable", feedback: undefined }),
      ...group("not-completed", { before: { state: "missing" }, completion: "not-verified" }),
      ...group("missed-baseline", { before: { state: "missing" } }),
    ];
    const result = summarize({ ...plan, enrollments });
    expect(result).toEqual({
      kind: "aggregate", unit: "enrollment", interpretation: "descriptive-not-causal",
      reach: { enrolled: 70, verifiedCompletion: { numerator: 60, denominator: 70, rate: 60 / 70 },
        baseline: { verified: 50, missing: 20, unverified: 0 }, baselineResponse: { numerator: 50, denominator: 70, rate: 50 / 70 },
        post: { verified: 60, missing: 0, unverified: 0 }, postResponse: { numerator: 60, denominator: 60, rate: 1 } },
      feedback: { answered: { numerator: 50, denominator: 60, rate: 50 / 60 }, useful: { numerator: 40, denominator: 50, rate: .8 },
        notYetUseful: 10, missing: 10 },
      pairedOutcome: { compared: { numerator: 30, denominator: 70, rate: 30 / 70 },
        higher: { numerator: 10, denominator: 30, rate: 1 / 3 }, same: 10, lower: 10, missing: 30, incomparable: 0, notAnalyzed: 10 },
    });
    expect(JSON.stringify(result)).not.toMatch(/internal-slot|optionKey|revision-1|one-approved-cohort/);
  });

  it("returns no invented gain for changed wording, order, scoring, context or expected version", () => {
    for (const changed of [
      { ...plan.after, contextDigest: "c".repeat(64) },
      { ...plan.after, promptDigest: "c".repeat(64) },
      { ...plan.after, question: "new-measure" },
      { ...plan.after, version: 9 },
      { ...plan.after, options: [...concept.options].reverse() },
      { ...plan.after, options: concept.options.map((o, i) => i === 0 ? { ...o, rank: 5 } : o) },
      { ...plan.after, options: concept.options.map((o, i) => i === 0 ? { ...o, wordingDigest: "9".repeat(64) } : o) },
    ]) expect(summarize({ ...plan, after: changed, enrollments: group("not-compared") })).toMatchObject({
      kind: "aggregate", pairedOutcome: { higher: { numerator: 0, denominator: 0, rate: null }, incomparable: 10 },
    });
    expect(summarize({ ...plan, enrollments: group("wrong-timing", {
      before: { ...before, state: "verified", timing: "after-confirmed-completion", optionKey: "low" },
    }) })).toMatchObject({ kind: "aggregate", reach: { baseline: { verified: 0, unverified: 10 } },
      pairedOutcome: { incomparable: 10, compared: { numerator: 0 }, higher: { rate: null } } });
  });

  it("withholds all counts and denominators when any complementary cell is too small", () => {
    expect(summarize({ ...plan, enrollments: group("tiny", {}, 9) })).toEqual({ kind: "suppressed" });
    expect(summarize({ ...plan, enrollments: [...group("large", {}, 25),
      ...group("tiny-denied", { pairing: "unavailable" }, 1)] })).toEqual({ kind: "suppressed" });
    expect(summarize({ ...plan, enrollments: [
      ...group("four-safe-margins", { feedback: "not-yet-useful" }, 20),
      ...group("more-margins", { after: { ...after, state: "verified", timing: "after-confirmed-completion", optionKey: "low" } }, 20),
      ...group("intersection", { after: { ...after, state: "verified", timing: "after-confirmed-completion", optionKey: "low" }, feedback: "not-yet-useful" }, 1),
    ] })).toEqual({ kind: "suppressed" });
  });

  it("fails closed for no cohort, an unsafe threshold, duplicate receipts or another course revision", () => {
    expect(summarize()).toEqual({ kind: "unavailable" });
    expect(summarize({ ...plan, minimumCellSize: 3, enrollments: group("a") })).toEqual({ kind: "unavailable" });
    const enrollments = group("duplicate");
    expect(summarize({ ...plan, enrollments: [...enrollments, enrollments[0]] })).toEqual({ kind: "unavailable" });
    expect(summarize({ ...plan, enrollments: group("wrong-rev", { revision: "revision-2" }) })).toEqual({ kind: "unavailable" });
  });

  it("does not even inspect optional choices unless pairing is permitted and both receipts qualify", () => {
    const forbiddenChoice = { ...before, state: "verified" as const, timing: "before-first-content" as const, get optionKey(): string {
      throw new Error("An unavailable pairing should not inspect answers");
    } };
    const noConsent = group("no-consent", { before: forbiddenChoice, pairing: "unavailable" });
    expect(summarize({ ...plan, enrollments: noConsent })).toMatchObject({
      kind: "aggregate", pairedOutcome: { notAnalyzed: 10, compared: { numerator: 0 } },
    });
    expect(summarize({ ...plan, enrollments: group("no-post", { before: forbiddenChoice, completion: "not-verified" }) }))
      .toMatchObject({ kind: "aggregate", pairedOutcome: { missing: 10, compared: { numerator: 0 } } });
  });
});

describe("runtime cohort read boundaries", () => {
  it("withholds malformed runtime snapshots without throwing or releasing counts", () => {
    const reviewed = { ...plan, enrollments: group("boundary") };
    const bad: unknown[] = [
      { ...reviewed, scope: null },
      { ...reviewed, before: null },
      { ...reviewed, after: undefined },
      { ...reviewed, enrollments: null },
      { ...reviewed, enrollments: [null] },
      { ...reviewed, enrollments: group("no-before", { before: null as unknown as Row["before"] }) },
      { ...reviewed, enrollments: group("no-post", { after: null as unknown as Row["after"] }) },
      { ...reviewed, before: { ...plan.before, options: [null, ...concept.options] } },
      { ...reviewed, before: { ...plan.before, options: {} } },
    ];
    for (const snapshot of bad) expect(summarize(snapshot as Cohort)).toEqual({ kind: "unavailable" });
  });
});
