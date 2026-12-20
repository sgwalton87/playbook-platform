import { expect, it } from "vitest";
import { buildScholarRecord } from "@/lib/scholar/record";

it("honors supplied standing when regenerating the canonical résumé from the same Scholar Record", () => {
  const certificates = [
    { id: "course-1", credential_name: "Money Lab", standing: "active", private_note: "staff-only" },
    { id: "course-2", credential_name: "Money Lab", standing: "active", private_url: "staff-only" },
    { id: "old", credential_name: "Withdrawn credential", standing: "withdrawn" },
    { id: "legacy", course_slug: "legacy-course" },
  ];
  const profile = { id: "fictional-scholar", first_name: "Fictional" };
  const first = buildScholarRecord({ profile, certificates });
  expect(first.ai.resume.certificates).toEqual(["Money Lab", "Money Lab", "legacy-course"]);
  expect(first.ai.canonicalProfile.engineInputs.resumeGeneration).not.toContain("Withdrawn credential");

  const current = certificates.map(record => record.id === "course-1" ? { ...record, standing: "withdrawn" } : record);
  const regenerated = buildScholarRecord({ profile, certificates: current });
  expect(regenerated.ai.resume.certificates).toEqual(["Money Lab", "legacy-course"]);
  expect(JSON.stringify(regenerated.ai.resume)).not.toMatch(/staff-only|course-[12]|Withdrawn credential/);
  expect(certificates[0].standing).toBe("active");
});
