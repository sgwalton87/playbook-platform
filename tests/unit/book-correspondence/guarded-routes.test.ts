import {expect,it} from "vitest";
import {isPublicRoute,shouldUseAppShell} from "@/lib/app-shell";
import {readFileSync} from "node:fs";
it.each(["/request-center/account","/request-center/contributor","/admin/correspondence"])("keeps %s under the existing private session guard",path=>{
 expect(isPublicRoute(path)).toBe(false);
 expect(shouldUseAppShell(path)).toBe(false);
 const page=readFileSync("app"+path+"/page.tsx","utf8");
 expect(page).toContain("Correspondence");
 expect(readFileSync("app/layout.tsx","utf8")).toContain("<SessionGuard>");
});
it("keeps the public landing handler free of private data reads",()=>{
 const route=readFileSync("app/request-center/route.ts","utf8");
 expect(route).not.toMatch(/\b(connection|command|rows)\(/);
 expect(route).toContain("accountLoginPage");
});
