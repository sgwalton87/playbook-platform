import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("transcript status continuity", () => {
  it("refreshes A-G data without remounting the successful upload status", () => {
    const source = readFileSync(join(process.cwd(), "app/transcript/page.tsx"), "utf8");

    expect(source).toContain("onParsed={() => void loadTranscript()}");
    expect(source).not.toContain("window.location.reload()");
  });

  it("keeps the academic record readable on mobile and preserves WCAG label contrast", () => {
    const source = readFileSync(join(process.cwd(), "app/transcript/page.tsx"), "utf8");

    const css = readFileSync(join(process.cwd(), "app/transcript/Transcript.module.css"), "utf8");
    for (const component of ["PlaybookPage", "PlaybookHero", "PlaybookMetric", "PlaybookCard"]) {
      expect(source).toContain("<" + component);
    }
    expect(source).not.toContain("transcript-sidebar");
    expect(source).toContain('aria-label="A-G education requirements"');
    expect(source).toContain("tabIndex={0}");
    expect(css).toContain("overflow-x: auto");
    expect(css).toContain("content: attr(data-label)");
    expect(source).toContain('data-label="Status"');
    expect(css).toContain("@media print");
    expect(css).toContain("color: #92400e; background: #fff7ed");
    expect(css).toContain("color: #475569");
  });
});
