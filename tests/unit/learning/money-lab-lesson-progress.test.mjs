// @vitest-environment node
import { expect, it } from "vitest";
import { lesson, version } from "@/lib/money-lab/lesson.mjs";
import { createSession, transition } from "@/lib/money-lab/session.mjs";

function workshop() {
  const now = Date.UTC(2026, 11, 15);
  const { row, code } = createSession("host", now);
  const enroll = { op: "enroll", code };
  const send = (actor, command) => {
    // Each request starts from the last saved payload, as it would after a reload.
    const { payload, result } = transition(structuredClone(row), actor, actor === "host", command, now);
    row.payload = payload;
    return result;
  };
  const read = (actor) => send(actor, { op: "read" });
  send("learner", enroll);
  const live = send("host", { op: "start", rev: read("host").rev, n: 0 });
  return { row, send, read, enroll, live, now };
}

it("keeps the learner on the budget question when the facilitator skips ahead", () => {
  const { send, read, live } = workshop();
  send("host", { op: "step", rev: live.rev, n: lesson.length - 1 });
  const budget = send("learner", { op: "advance", rev: read("learner").rev, n: 0 });
  expect(budget.step).toBe(lesson.length - 1);
  expect(budget.person.step).toBe(1);

  const answer = (n) => send("learner", { op: "advance", rev: budget.rev, n });
  expect(() => answer(0)).toThrow("Unavailable action"); // $25 instead of $50
  expect(read("learner")).toMatchObject({ rev: budget.rev, person: { step: 1 } });
  const banking = answer(1);
  expect(banking.person.step).toBe(2);

  // Credit is correct for the next question, but the budget revision is stale.
  expect(() => answer(0)).toThrow("Unavailable action");
  expect(read("learner").person.step).toBe(2);
  const next = send("learner", { op: "advance", rev: banking.rev, n: 0 });
  expect(next.person.step).toBe(3);
  expect(read("host").counts.complete).toBe(0);
});

it("rejects re-entry under a different lesson version without replacing a completion", () => {
  const { row, send, read, enroll, now } = workshop();
  let learner = read("learner");
  for (const item of lesson) {
    expect(read("host").counts.complete).toBe(0);
    learner = send("learner", { op: "advance", rev: learner.rev, n: item[4] ?? 0 });
  }
  expect(read("host").counts.complete).toBe(1);

  // Change only the stored version. The room, learner, code and clock stay valid.
  const older = structuredClone(row);
  older.payload.version = version + "-previous";
  const before = structuredClone(older);
  expect(() => transition(older, "learner", false, enroll, now)).toThrow("Unavailable");
  expect(older).toEqual(before);

  expect(send("learner", enroll).person.step).toBe(lesson.length);
  expect(read("host").counts.complete).toBe(1);
});
