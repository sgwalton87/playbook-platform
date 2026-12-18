// @vitest-environment node
import { expect, it } from "vitest";
import { makePdf, scholarSections } from "@/lib/playbook-record/print";

it("preserves credential standing and clarifies the as-of date in both Record PDFs", async () => {
  const input = {
    exportedAt: "2026-12-18T12:05:00Z",
    credentials: [
      { name: "Example withdrawn", standing: "withdrawn", issuedAt: "2026-12-11" },
      { name: "Example active", standing: "active", issuedAt: "2026-12-11" },
      { name: "Example legacy", standing: null, issuedAt: "2026-12-10" },
    ],
  };
  for (const title of ["My Scholar Record", "My learning record"]) {
    const sections = scholarSections(input);
    const lines = sections.find(({ title }) => title === "Credentials")?.lines ?? [];
    expect(lines[0]).toContain("2026-12-18T12:05:00.000Z");
    expect(lines[0]).toContain("does not verify current standing");
    expect(lines).toEqual(expect.arrayContaining([
      expect.stringMatching(/Example withdrawn.*Withdrawn in this snapshot/),
      expect.stringMatching(/Example active.*Active in this snapshot/),
      expect.stringMatching(/Example legacy.*Standing not recorded/),
    ]));
    const blob = await makePdf(title, sections);
    expect(blob.type).toBe("application/pdf");
    expect(Buffer.from(await blob.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  }
});

it("does not invent an as-of time or status for a legacy export", () => {
  const lines = scholarSections({ exportedAt: "unknown", credentials: [{ name: "Legacy course" }] })[0].lines;
  expect(lines[0]).not.toContain("Record export:");
  expect(lines[1]).toContain("Standing not recorded");
});
