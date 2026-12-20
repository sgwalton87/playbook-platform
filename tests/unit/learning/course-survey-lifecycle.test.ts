import { describe, expect, it } from "vitest";
import { getOptionalCourseSurveyOffer } from "../../../lib/money-lab/course-survey-lifecycle";

type Input = Parameters<typeof getOptionalCourseSurveyOffer>[0];
const context = { courseSlug: "synthetic-course", revision: "published-3", participantKey: "opaque-synthetic" };
const before = { id: "baseline", version: 1 };
const after = { id: "feedback", version: 2 };

function input(state: NonNullable<Input["verifiedProgress"]>["state"] = "before-first-lesson"): Input {
  return {
    authenticatedContext: context,
    verifiedProgress: { context, state },
    approvedMapping: { courseSlug: context.courseSlug, revision: context.revision, before, after },
    surveyReceipts: [],
  };
}

describe("optional course survey lifecycle", () => {
  it("selects before only ahead of first lesson and after only for confirmed completion", () => {
    expect(getOptionalCourseSurveyOffer(input())).toEqual({ phase: "before", survey: before, optional: true });
    expect(getOptionalCourseSurveyOffer(input("completed"))).toEqual({ phase: "after", survey: after, optional: true });
    expect(getOptionalCourseSurveyOffer(input("started"))).toBeNull();
    expect(getOptionalCourseSurveyOffer(input("unverified"))).toBeNull();
  });

  it.each(["skipped", "submitted"] as const)("does not reopen an already %s phase, with copy changes", disposition => {
    const oldReceipt = { context, phase: "before" as const, survey: { ...before, version: 0 }, disposition };
    expect(getOptionalCourseSurveyOffer({ ...input(), surveyReceipts: [oldReceipt] })).toBeNull();
    expect(getOptionalCourseSurveyOffer({ ...input("completed"), surveyReceipts: [oldReceipt] })?.phase).toBe("after");
    expect(getOptionalCourseSurveyOffer({ ...input("completed"), surveyReceipts: [{
      context, phase: "after", survey: after, disposition,
    }] })).toBeNull();
  });

  it("does not allow another learner or revision to suppress the offer", () => {
    const receipt = { context, phase: "before" as const, survey: before, disposition: "submitted" as const };
    expect(getOptionalCourseSurveyOffer({ ...input(), surveyReceipts: [
      { ...receipt, context: { ...context, participantKey: "a-different-learner" } },
      { ...receipt, context: { ...context, revision: "different" } },
      { ...receipt, context: { ...context, courseSlug: "different-course" } },
    ] })?.phase).toBe("before");
  });

  it("declines to offer for absent auth, unhydrated receipts, stale completion or stale mappings", () => {
    const complete = input("completed");
    expect(getOptionalCourseSurveyOffer({ ...complete, authenticatedContext: null })).toBeNull();
    expect(getOptionalCourseSurveyOffer({ ...complete, surveyReceipts: null })).toBeNull();
    expect(getOptionalCourseSurveyOffer({ ...complete, verifiedProgress: {
      context: { ...context, revision: "previous" }, state: "completed",
    } })).toBeNull();
    expect(getOptionalCourseSurveyOffer({ ...complete, verifiedProgress: {
      context: { ...context, participantKey: "different" }, state: "completed",
    } })).toBeNull();
    expect(getOptionalCourseSurveyOffer({ ...complete, approvedMapping: {
      courseSlug: context.courseSlug, revision: "previous", before, after,
    } })).toBeNull();
  });

  it("declines unavailable instruments rather than impacting lesson or credential state", () => {
    const next = input();
    expect(getOptionalCourseSurveyOffer({ ...next, approvedMapping: {
      courseSlug: context.courseSlug, revision: context.revision, before: { ...before, version: 0 }, after,
    } })).toBeNull();
    expect(getOptionalCourseSurveyOffer({ ...next, approvedMapping: {
      courseSlug: context.courseSlug, revision: context.revision, before, after: before,
    } })).toBeNull();
  });
});
