import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { existsSync } from "node:fs";
import { getFirstLoginTutorial, getTutorialProgress } from "@/lib/tutorial";
import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import FirstLoginTour from "@/components/tutorial/FirstLoginTour";
import { GET, PATCH } from "@/app/api/guided-tour/progress/route";
import { NextRequest } from "next/server";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({requireUser: auth}));
vi.mock("@/components/experience/ExperienceModeBanner", () => ({default: () => null}));
afterEach(() => {cleanup();vi.unstubAllGlobals();auth.mockReset();});

function fixture(role: string, noReceipt = false) {
  let row: Record<string,unknown> | null = null;
  let writes = 0;
  const supabase = { from(table: string) {
    let values: Record<string,unknown> | undefined;
    const filters = new Map<string,unknown>();
    const q = {
      select: () => q,
      eq: (column:string, value:unknown) => {filters.set(column,value);return q;},
      insert: (payload:Record<string,unknown>) => {values=payload;return q;},
      update: (payload:Record<string,unknown>) => {values=payload;return q;},
      maybeSingle: async () => {
        if (table === "profiles") return {data:{role,is_active:true}};
        if (values) {
          expect(values.user_id ?? filters.get("user_id")).toBe("fixture");
          writes++;
          row = {...row,...values};
          if (noReceipt) return {data:null};
        }
        return {data:row};
      },
    };
    return q;
  }};
  auth.mockResolvedValue({supabase,user:{id:"fixture"}});
  vi.stubGlobal("fetch", async (_url:string, init:RequestInit) =>
    init.method === "PATCH" ? PATCH(new NextRequest("http://localhost/api/guided-tour/progress",{method: "PATCH", body: String(init.body)})) : GET());
  return () => writes;
}

it.each(PUBLIC_ONBOARDING_ROLES)("saves and resumes the %s tour without granting task completion", async role => {
  const writes=fixture(role);
  const steps=getFirstLoginTutorial(role);
  expect(new Set(steps.map(s=>s.id)).size).toBe(5);
  for (const step of steps) expect(existsSync("app"+step.href.split(/[?#]/)[0]+"/page.tsx"),step.href).toBe(true);
  expect(getTutorialProgress(role,[steps[0].id,steps[0].id,"invalid"])).toBe(20);
  expect(getTutorialProgress(role,steps.map(s=>s.id))).toBe(100);
  const view=render(<FirstLoginTour/>);
  await screen.findByText(/0% reviewed/);
  expect(screen.getByRole("link",{name:/Return to/}).getAttribute("href")).toBe(PLAYBOOK_ROLES[role].osRoute);
  expect(writes()).toBe(0);
  fireEvent.click(screen.getAllByRole("checkbox")[0]);
  await screen.findByText(/20% reviewed/);
  view.unmount();
  render(<FirstLoginTour/>);
  await screen.findByText(/20% reviewed/);
  expect(screen.getAllByRole("checkbox")[0]).toHaveProperty("checked", true);
  fireEvent.click(screen.getAllByRole("checkbox")[0]);
  await waitFor(()=>expect(screen.getByRole("progressbar")).toHaveProperty("value",0));
  expect(writes()).toBe(2);
});
it("does not announce unconfirmed progress",async()=>{
  fixture("family",true);
  render(<FirstLoginTour/>);
  fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
  await screen.findByRole("alert");
  expect(screen.queryByText(/20% reviewed/)).toBeNull();
});
it.each(["admin","founder","unknown"])("does not assign %s a public tour",async role=>{
  fixture(role);
  expect((await GET()).status).toBe(409);
});
it("rejects another owner or role before writing",async()=>{
  const writes=fixture("family");
  for (const change of [{owner:"other"},{role:"scholar"},{id:"invalid"}]) {
    const result=await PATCH(new NextRequest("http://localhost/api/guided-tour/progress",{method:"PATCH",body:JSON.stringify({
      owner:"fixture",role:"family",checked:true,id:getFirstLoginTutorial("family")[0].id,...change,
    })}));
    expect([400,409]).toContain(result.status);
  }
  expect(writes()).toBe(0);
});
