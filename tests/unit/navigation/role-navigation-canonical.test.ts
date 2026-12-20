import { describe, expect, it } from "vitest";
import { getRoleNavigation, normalizeNavigationRole } from "@/lib/navigation/roleNavigation";

describe("Canonical role navigation", () => {
  it.each(["admin", "founder"])("keeps %s verification review in desktop and mobile primary navigation", role => {
    const nav = getRoleNavigation("brand-partner", role);
    expect(nav.home).toBe(role === "founder" ? "/founder" : "/admin");
    expect(nav.items[0]).toMatchObject({href:"/admin",label:"Back office"});
    expect(nav.items[1]).toMatchObject({href:"/admin/verification",label:"Verification Review"});
    expect(nav.items.some(item => item.href === "/profile")).toBe(true);
  });
  it.each([["scholar", "/dashboard"], ["scholar_athlete", "/scholar-athlete-os"]])(
    "keeps %s primary social destinations and education tools accessible",
    (role, home) => {
      const nav = getRoleNavigation(null, role);
      expect(nav.primaryItems?.map(item => [item.label, item.href])).toEqual([
        ["Home", home], ["Feed", "/feed"], ["Network", "/scholar-network"],
        ["Inbox", "/messages"], ["Profile", "/profile"],
      ]);
      expect(nav.items.slice(0, 5)).toEqual(nav.primaryItems);
      expect(nav.items.slice(5).map(item => item.href)).toEqual(expect.arrayContaining([
        "/start", "/transcript", "/academic-readiness", "/compass", "/courses", "/support-network",
      ]));
      expect(new Set(nav.items.map(item => item.href)).size).toBe(nav.items.length);
    },
  );
  it.each(["founder", "brand-partner", "transition-youth", "unknown"])(
    "preserves the existing primary navigation for %s",
    role => expect(getRoleNavigation(null, role).primaryItems).toBeUndefined(),
  );
  it("does not treat a user-selected profile mode as reviewer authority", () => {
    expect(getRoleNavigation("admin", "brand-partner").items.some(item => item.href === "/admin")).toBe(false);
    expect(getRoleNavigation("founder", "scholar").items.some(item => item.href === "/admin")).toBe(false);
  });
  it("preserves learner home while showing review access for a separately authorized admin", () => {
    const nav = getRoleNavigation(null, "scholar_athlete", true);
    expect(nav.home).toBe("/scholar-athlete-os");
    expect(nav.items.some(item => item.href === "/admin")).toBe(true);
    expect(nav.items.some(item => item.href === "/founder")).toBe(true);
    expect(getRoleNavigation(null, "scholar_athlete", false).items.some(item => item.href === "/admin")).toBe(false);
  });
  it("routes stored underscore role aliases to their correct OS", () => {
    expect(getRoleNavigation(null, "scholar_athlete").home).toBe("/scholar-athlete-os");
    expect(getRoleNavigation(null, "athlete-abroad").home).toBe("/athlete-abroad-os");
    expect(getRoleNavigation(null, "college-coach").home).toBe("/recruiting-os");
  });
  it("never exposes Scholar or other role navigation for unknown identities", () => {
    expect(normalizeNavigationRole("unknown_role")).toBeNull();
    expect(getRoleNavigation("unknown_role").home).toBe("/start");
    expect(getRoleNavigation("unknown_role").items.some((item) => item.href === "/dashboard")).toBe(false);
    expect(getRoleNavigation().home).toBe("/start");
  });
});
