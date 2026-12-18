import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  buildRecommenderEmail,
  buildRecommenderRequest,
  updateRecommenderRequestStatus,
} from "@/lib/recommenders";
import {
  buildPortfolioPdfPayload,
  buildPrintablePortfolioHtml,
} from "@/lib/opportunity-toolkit";
import RecommenderWorkflowDashboard from "@/components/recommenders/RecommenderWorkflowDashboard";

describe("PDF Export + Recommender Workflow", () => {
  it("builds recommender request", () => {
    const request = buildRecommenderRequest({
      scholarId: "s1",
      scholarName: "Maya",
      recommenderName: "Coach",
      recommenderEmail: "coach@example.com",
      recommenderRole: "coach",
      opportunityName: "Scholarship",
      evidence: ["Leadership"],
    });

    expect(request.status).toBe("draft");
  });

  it("updates recommender request status", () => {
    const request = buildRecommenderRequest({
      scholarId: "s1",
      scholarName: "Maya",
      recommenderName: "Coach",
      recommenderEmail: "coach@example.com",
      recommenderRole: "coach",
      opportunityName: "Scholarship",
      evidence: [],
    });

    expect(updateRecommenderRequestStatus(request, "sent").status).toBe("sent");
  });

  it("builds recommender email", () => {
    const email = buildRecommenderEmail({
      recommenderName: "Coach",
      scholarName: "Maya",
      opportunityName: "Scholarship",
      requestUrl: "https://playbook.test/recommenders",
    });

    expect(email.subject).toContain("Maya");
  });

  it("builds PDF payload and printable HTML", () => {
    const payload = buildPortfolioPdfPayload({
      scholarName: "Maya",
      targetUse: "scholarship",
      resume: {},
      bragSheet: {},
      recommendationLetter: "Letter",
    });

    expect(payload.filename).toContain("Maya");
    expect(buildPrintablePortfolioHtml(payload)).toContain("Portfolio Packet");
  });

  it("keeps optional checklist choices local to the mounted dashboard", () => {
    const { unmount } = render(<RecommenderWorkflowDashboard />);
    const summary = screen.getByText("Optional recommendation letter checklist");
    fireEvent.click(summary);
    const checklist = within(summary.closest("details")!);
    expect(checklist.getByText(/do not verify evidence, record consent, or change your request/i)).toBeTruthy();
    const choices = checklist.getAllByRole<HTMLInputElement>("checkbox");
    expect(choices).toHaveLength(3);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected request"));
    const storageSpy = vi.spyOn(Storage.prototype, "setItem");
    try {
      for (const choice of choices) {
        expect(choice.form).toBeNull();
        expect(choice.checked).toBe(false);
        fireEvent.click(choice);
      }
      fireEvent.click(summary);
      fireEvent.click(summary);
      expect(choices.every(choice => choice.checked)).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(storageSpy).not.toHaveBeenCalled();
      unmount();
      render(<RecommenderWorkflowDashboard />);
      fireEvent.click(screen.getByText("Optional recommendation letter checklist"));
      expect(screen.getAllByRole<HTMLInputElement>("checkbox").every(choice => !choice.checked)).toBe(true);
    } finally {
      fetchSpy.mockRestore();
      storageSpy.mockRestore();
    }
  });
});
