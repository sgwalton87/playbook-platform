import {it,expect} from "vitest";
import {studioGroups} from "@/lib/office/studio";
import {existsSync} from "node:fs";
import {sections,findSections,downloadData} from "@/lib/office/sections";
it("covers all sections and links to real routes",()=>{
 expect(new Set(sections.map(s=>s.id)).size).toBe(14);
 for(const section of sections)for(const [,href] of section.links)
  expect(existsSync("app"+href.split(/[?#]/)[0]+"/page.tsx"),href).toBe(true);
 expect(findSections("attendance").some(s=>s.id==="events")).toBe(true);
 expect(findSections("NoMatchesHere")).toHaveLength(0);
});
it("exports summary fields only and neutralizes spreadsheet formulas",()=>{
 const csv=downloadData({Profiles:1},[{ref:"private",stamp:null,kind:"Accounts",status:"1",label:"=2+2",detail:"active"}]);
 expect(csv).toContain("'=2+2");
 expect(csv).not.toContain("private");
});
it("preserves the 42 Studio destinations across five groups",()=>{
 const routes=studioGroups.flatMap(group=>group.tools.map(item=>item.href));
 expect(studioGroups).toHaveLength(5);
 expect(new Set(routes).size).toBe(42);
 for(const route of routes)expect(existsSync("app"+route.split("#")[0]+"/page.tsx"),route).toBe(true);
});
