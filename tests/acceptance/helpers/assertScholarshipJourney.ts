import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";

export async function assertScholarshipJourney(page: Page, owner: string) {
  assertLocalSyntheticAuthTarget();
  if (!process.env.PBOS_QA_JOURNEY_FILE || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:54321" ||
      new URL(page.url()).origin !== "http://127.0.0.1:3000" || !/^[a-f0-9-]{36}$/.test(owner)) throw Error("Isolation required");
  function sql(input:string) {
    return execFileSync("psql",["-X","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres","-qAt","-v","ON_ERROR_STOP=1"],
      {input,env:{NODE_ENV:"test",PATH:process.env.PATH,PGPASSWORD:"postgres"},encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
  }
  const partner=randomUUID();
  sql(`begin;
    insert into public.brand_partners(id,partner_key,name,category) values ('${partner}','${partner}','Fictional sponsor','education');
    insert into public.marketplace_opportunities(partner_id,created_by,opportunity_type,title,description,external_url,eligibility,deadline,status,published_at)
    select '${partner}','${owner}','scholarship',title,'Fictional scholarship for isolated testing','https://sponsor.example.invalid/award',
    '["Fictional grades"]',d,'published',now() from (values ('Future award',current_date+10),('Missing date',null),
    ('Past award',current_date-3),('Today award',current_date)) as cases(title,d);
    commit;`);
  await page.setViewportSize({width:390,height:844});
  await page.goto("/scholarships");
  const checklist=page.getByText("Checklist Before Searching",{exact:true});
  await checklist.press("Enter");
  await page.getByLabel("Avoid upfront fees").check();
  const card=(name:string)=>page.getByRole("article").filter({has:page.getByRole("heading",{name,exact:true})});
  const start=(name:string)=>card(name).getByRole("link",{name:/Start Application Workspace/});
  await expect(start("Future award")).toBeVisible();
  for(const name of ["Missing date","Today award"]){
    await expect(card(name)).toBeVisible();
    await expect(start(name)).toHaveCount(0);
  }
  await expect(card("Past award")).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.setViewportSize({width:1440,height:900});
  await expect(start("Future award")).toBeVisible();
  await page.getByLabel("Search scholarships").fill("Future award");
  await expect(card("Missing date")).toHaveCount(0);
  const id=sql(`select id from public.marketplace_opportunities where partner_id='${partner}' and title='Future award'`);
  await start("Future award").click();
  await expect(page).toHaveURL(/application-workspaces\?/);
  expect(new URL(page.url()).searchParams.get("opportunityId")).toBe(id);
}
