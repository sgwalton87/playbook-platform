import { describe, expect, it } from "vitest";
import {
  classifyCredentialReviewPacket as classify,
  type CredentialReviewPacket,
} from "@/lib/scholar/credential-review-readiness";

const packet: CredentialReviewPacket = {
  noticeRevision: 2,
  observedAt: 100,
  receipt: { noticeRevision: 2, accessibleAt: 50, responseDueAt: 100, access: "confirmed" },
  response: { state: "none" },
  accommodationPending: false,
};

describe("credential review packet readiness (no authority or writes)", () => {
  it("keeps the response period open until the exact deadline", () => {
    expect(classify({ ...packet, observedAt: 99 })).toEqual({ status: "awaiting-response", dueAt: 100 });
    expect(classify(packet)).toEqual({ status: "ready-for-human-review" });
  });

  it("holds without a current confirmed receipt, even after the deadline", () => {
    for (const receipt of [null, { noticeRevision: 1, accessibleAt: 50, responseDueAt: 100, access: "confirmed" },
      { noticeRevision: 2, accessibleAt: 50, responseDueAt: 100, access: "disputed" },
      { noticeRevision: 2, accessibleAt: 50, responseDueAt: 100, access: "unavailable" }] as const) {
      expect(classify({ ...packet, receipt })).toEqual({ status: "hold", reason: "notice-not-verified" });
    }
  });

  it("holds for an outstanding accommodation after the deadline", () => {
    expect(classify({ ...packet, accommodationPending: true, observedAt: 200 }))
      .toEqual({ status: "hold", reason: "accommodation-pending" });
  });

  it("never treats a submitted but unread response as silence", () => {
    expect(classify({ ...packet, response: { state: "pending-review", noticeRevision: 2 } }))
      .toEqual({ status: "hold", reason: "response-not-reviewed" });
  });

  it("does not reopen the queue with a review from an earlier notice revision", () => {
    expect(classify({ ...packet, response: { state: "reviewed", noticeRevision: 1, reviewedAt: 80 } }))
      .toEqual({ status: "hold", reason: "invalid-evidence" });
  });

  it("rejects a future review and allows a same-revision review only after the window", () => {
    const response = { state: "reviewed", noticeRevision: 2, reviewedAt: 80 } as const;
    expect(classify({ ...packet, observedAt: 79, response })).toEqual({ status: "hold", reason: "invalid-evidence" });
    expect(classify({ ...packet, observedAt: 95, response })).toEqual({ status: "awaiting-response", dueAt: 100 });
    expect(classify({ ...packet, response })).toEqual({ status: "ready-for-human-review" });
  });

  it("distinguishes unknown response state from verified absence", () => {
    expect(classify({ ...packet, response: { state: "unknown" } }))
      .toEqual({ status: "hold", reason: "response-not-verified" });
  });

  it("holds when the receipt has a future access time or does not give a response interval", () => {
    for (const [accessibleAt, responseDueAt] of [[101, 111], [55, 55], [56, 55]]) {
      expect(classify({ ...packet, receipt: { noticeRevision: 2, accessibleAt, responseDueAt, access: "confirmed" } }))
        .toEqual({ status: "hold", reason: "invalid-evidence" });
    }
  });

  it("rejects a reviewed disposition that predates access to the current notice", () => {
    expect(classify({ ...packet, response: { state: "reviewed", noticeRevision: 2, reviewedAt: 49 } }))
      .toEqual({ status: "hold", reason: "invalid-evidence" });
  });

  it("fails closed for invalid times and revisions", () => {
    expect(classify({ ...packet, observedAt: Infinity })).toEqual({ status: "hold", reason: "invalid-evidence" });
    expect(classify({ ...packet, noticeRevision: 0 })).toEqual({ status: "hold", reason: "invalid-evidence" });
    expect(classify({ ...packet, receipt: { noticeRevision: 2, accessibleAt: 50, responseDueAt: NaN, access: "confirmed" } }))
      .toEqual({ status: "hold", reason: "invalid-evidence" });
  });
});
