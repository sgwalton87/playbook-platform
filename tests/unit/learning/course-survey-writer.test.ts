import { describe, expect, it, vi } from "vitest";
import { createPrivateCourseSurveyWriter } from "../../../lib/money-lab/course-survey-writer.server";

vi.mock("server-only", () => ({}));

type Dependencies = Parameters<typeof createPrivateCourseSurveyWriter>[0];
type Write = Parameters<Dependencies["writeOnce"]>[0];
type Scope = NonNullable<Awaited<ReturnType<Dependencies["authorize"]>>>;
const scope = { participantKey: "synthetic-learner-A", courseSlug: "fixture-course", revision: "published-v1",
  phase: "before", survey: { id: "baseline", version: 1 } } as const;
const publicScope = { courseSlug: scope.courseSlug, revision: scope.revision, phase: scope.phase, survey: scope.survey };
const submission = { ...publicScope, disposition: "submitted", answers: { confidence: "choice-2", goal: "choice-1" } };

function setup() {
  const records = new Map<string, Write>();
  const writeOnce = vi.fn<Dependencies["writeOnce"]>(async record => {
    const existing = records.get(record.receipt.slot);
    if (existing) return { kind: "existing", fingerprint: existing.receipt.fingerprint };
    records.set(record.receipt.slot, record);
    return { kind: "inserted" };
  });
  const authorize = vi.fn<Dependencies["authorize"]>(async () => scope);
  const validateAnswers = vi.fn<Dependencies["validateAnswers"]>((_survey, answers) =>
    Object.entries(answers).every(([id, answer]) => ["confidence", "goal"].includes(id) && /^choice-[12]$/.test(answer)));
  const write = createPrivateCourseSurveyWriter({
    fingerprintKey: new Uint8Array(32).fill(7), writeOnce, authorize, validateAnswers,
  });
  return { write, records, writeOnce, authorize, validateAnswers };
}

describe("private course-survey writer", () => {
  it("inserts once under concurrent calls and accepts only an exact semantic replay", async () => {
    const { write, records } = setup();
    expect((await Promise.all([write(submission), write(submission)])).sort()).toEqual(["accepted", "replayed"]);
    expect(await write({ ...submission, answers: { goal: "choice-1", confidence: "choice-2" } })).toBe("replayed");
    expect(await write({ ...submission, answers: { confidence: "choice-1", goal: "choice-1" } })).toBe("conflict");
    expect(records.size).toBe(1);
    const record = [...records.values()][0];
    expect(record.response?.answers).toEqual(submission.answers);
    expect(record.receipt).not.toHaveProperty("answers");
    expect(record.receipt).not.toHaveProperty("participantKey");
  });

  it("stores a skip without an answer record and never overwrites it with a submit", async () => {
    const { write, records } = setup();
    const skip = { ...publicScope, disposition: "skipped" };
    expect(await write(skip)).toBe("accepted");
    expect(await write(skip)).toBe("replayed");
    expect(await write({ ...skip, answers: {} })).toBe("invalid");
    expect(await write(submission)).toBe("conflict");
    expect([...records.values()][0].response).toBeNull();
    expect([...records.values()][0].receipt.disposition).toBe("skipped");
  });

  it("requires authorization and current revision, phase and definition before accessing storage", async () => {
    const { write, writeOnce, authorize } = setup();
    authorize.mockResolvedValueOnce(null);
    expect(await write(submission)).toBe("unavailable");
    expect(await write({ ...submission, revision: "stale" })).toBe("unavailable");
    expect(await write({ ...submission, phase: "after" })).toBe("unavailable");
    expect(await write({ ...submission, survey: { ...submission.survey, version: 2 } })).toBe("unavailable");
    expect(await write({ ...submission, participantKey: scope.participantKey })).toBe("invalid");
    expect(await write({ ...submission, answers: { email: "test@example.test" } })).toBe("invalid");
    expect(writeOnce).not.toHaveBeenCalled();
  });

  it("does not disclose a different learner's receipt", async () => {
    const { write, authorize, records } = setup();
    expect(await write(submission)).toBe("accepted");
    const other: Scope = { ...scope, participantKey: "synthetic-learner-B" };
    authorize.mockResolvedValue(other);
    expect(await write(submission)).toBe("accepted");
    expect(records.size).toBe(2);
  });

  it("treats a new instrument version in the same authorized phase as a conflict", async () => {
    const { write, authorize, records } = setup();
    expect(await write(submission)).toBe("accepted");
    const survey = { ...scope.survey, version: 2 };
    authorize.mockResolvedValue({ ...scope, survey });
    expect(await write({ ...submission, survey })).toBe("conflict");
    expect(records.size).toBe(1);
  });

  it("reconciles a lost acknowledgment without replacing the committed record", async () => {
    const { write, records, writeOnce } = setup();
    writeOnce.mockImplementationOnce(async record => {
      records.set(record.receipt.slot, record);
      throw new Error("Synthetic acknowledgment lost after commit");
    });
    expect(await write(submission)).toBe("unavailable");
    expect(await write(submission)).toBe("replayed");
    expect(records.size).toBe(1);
  });

  it("does not leak backend errors or conflate retry with a successful write", async () => {
    const { write, records, writeOnce } = setup();
    writeOnce.mockRejectedValueOnce(new Error("Private backend failure"));
    expect(await write(submission)).toBe("unavailable");
    expect(records.size).toBe(0);
    expect(await write(submission)).toBe("accepted");
  });
});
