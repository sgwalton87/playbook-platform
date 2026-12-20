import { describe, expect, it } from "vitest";
import { buildResumeFromScholarData, buildScholarApplicationData } from "@/lib/scholar-data/scholarApplicationData";

describe("owner-scoped résumé evidence projection", () => {
  it("reads current canonical certificate names but omits explicitly non-current credentials", () => {
    const data = buildScholarApplicationData({ certificates: [
      { id: "x", credential_name: "Family Money Lab", standing: "active", issued_at: "2026-12-02" },
      { id: "y", certificate_name: "Withdrawn course", standing: "withdrawn" },
      { id: "z", title: "Unexpected state", standing: "pending" },
      { id: "legacy", title: "Legacy learning" },
    ] });
    expect(data.certificates).toEqual([
      { sourceId: "x", title: "Family Money Lab", issuedAt: "2026-12-02" },
      { sourceId: "legacy", title: "Legacy learning", issuedAt: null },
    ]);
    expect(buildResumeFromScholarData(data).sections.certificates).toEqual(["Family Money Lab", "Legacy learning"]);
  });

  it("retains distinct source IDs for same-title evidence without exporting private metadata", () => {
    const data = buildScholarApplicationData({ evidence: [
      { id: "a", title: "Peer mentor", notes: "internal case notes", issued_at: "2026-12-02" },
      { id: 27, name: "Peer mentor", url: "private evidence" },
      { id: "c", title: "Old verification", verification_state: "revoked" },
      { id: "d", title: "Previous record", verification_state: "withdrawn" },
    ] });
    expect(data.evidence).toEqual([
      { sourceId: "a", title: "Peer mentor", issuedAt: "2026-12-02" },
      { sourceId: "27", title: "Peer mentor", issuedAt: null },
    ]);
    expect(buildResumeFromScholarData(data).sections.evidence).toEqual(["Peer mentor", "Peer mentor"]);
  });
});
