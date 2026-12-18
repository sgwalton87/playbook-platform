import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CredentialReviewStatus } from "@/components/learning/CredentialReviewStatus";

describe("staff credential review status", () => {
  it("announces that a learner response needs review without rendering decision controls", () => {
    render(<CredentialReviewStatus readiness={{ status: "hold", reason: "response-not-reviewed" }} />);
    expect(screen.getByRole("status").textContent).toContain("Review on hold");
    expect(screen.getByText("Read the learner’s response before considering a decision.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows an unambiguous deadline with a machine-readable date", () => {
    const dateTime = "2026-12-21T18:30:00.000Z";
    render(<CredentialReviewStatus readiness={{ status: "awaiting-response", dueAt: Date.parse(dateTime) }} />);
    expect(screen.getByText(/Dec 21, 2026.*6:30 PM UTC/).getAttribute("datetime")).toBe(dateTime);
  });

  it("does not crash or imply readiness for an unrenderable deadline", () => {
    render(<CredentialReviewStatus readiness={{ status: "awaiting-response", dueAt: Number.MAX_SAFE_INTEGER }} />);
    expect(screen.getByRole("status").textContent).toContain("Review on hold");
  });

  it("distinguishes a ready packet from a credential decision", () => {
    render(<CredentialReviewStatus readiness={{ status: "ready-for-human-review" }} />);
    expect(screen.getByRole("status").textContent).toContain("Ready for human review");
    expect(screen.getByText(/does not record a decision/)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("asks staff to verify missing response evidence rather than assuming silence", () => {
    render(<CredentialReviewStatus readiness={{ status: "hold", reason: "response-not-verified" }} />);
    expect(screen.getByRole("status").textContent).toContain("Do not assume there was no reply.");
  });
});
