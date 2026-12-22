// @vitest-environment node
import { resolve } from "node:path";
import { Font } from "@react-pdf/renderer";
import { expect, it, vi } from "vitest";

it("renders saved Scholar sections as a multilingual unofficial PDF without private fields", async () => {
  // The renderer receives a browser URL in the app. Resolve only that font from disk here.
  const register = Font.register.bind(Font);
  const spy = vi.spyOn(Font, "register").mockImplementation(data => {
    if ("src" in data && data.src === "/fonts/unifont.ttf") {
      return register({...data, src: resolve("public/fonts/unifont.ttf")});
    }
    return register(data);
  });
  try {
    const { scholarSections, makePdf } = await import("@/lib/playbook-record/print");
    const sections = scholarSections({
      summary:"學習 • résumé",
      achievements:[{title:"Service", evidence:"PRIVATE"}],
      activities:[{name:"Mentoring", hours:0}],
      requirements:[{subject:"Art",yearsCompleted:0,yearsRequired:1}],
      credentials:[{name:"Studio", courseSlug:"course-a", owner:"PRIVATE"}],
      badges:[{name:"Leadership"}],
    });
    expect(sections.map(s=>s.title)).toEqual(["My story","Achievements","Activities","A-G progress","Credentials","Badges"]);
    expect(JSON.stringify(sections)).not.toContain("PRIVATE");
    expect(sections[2].lines[0]).toContain("0 hours");
    expect(scholarSections({})).toEqual([]);
    const file = await makePdf("My Scholar Record",sections);
    expect(file.type).toBe("application/pdf");
    expect(await file.slice(0,5).text()).toBe("%PDF-");
    expect(await file.slice(-20).text()).toContain("%%EOF");
  } finally {
    spy.mockRestore();
  }
}, 30000);
