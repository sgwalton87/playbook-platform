import {it,expect} from "vitest";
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
