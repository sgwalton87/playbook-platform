import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";
import { assertM05RecordDraft } from "./assertM05RecordDraft";

export function missionChecks(page:Page, owner:string) {
  assertLocalSyntheticAuthTarget();
  if (!process.env.PBOS_QA_JOURNEY_FILE || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:54321" ||
      new URL(page.url()).origin !== "http://127.0.0.1:3000" || !/^[a-f0-9-]{36}$/.test(owner)) throw Error("Isolation required");
  function sql(input:string) {
    return execFileSync("psql",["-X","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres","-qAt","-v","ON_ERROR_STOP=1"],
      {input,env:{PATH:process.env.PATH,PGPASSWORD:"postgres"},encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
  }
  const active = `profile_id='${owner}' and status='active' and deleted_at is null`;
  const readDurable = async () => JSON.parse(sql(`select json_build_object('summary',summary,'revision',updated_at,
    'receipts',(select count(*) from private.record_summary_receipts where actor='${owner}'),
    'verification',json_build_array((select json_agg(v order by id) from public.verifications v),
    (select json_agg(b order by id) from public.achievement_badges b))) from public.playbook_records where ${active}`));
  const sourceOptionLabel = "Fictional service project";
  return {
    async seed() {
      sql(`begin;
        insert into public.playbook_records(profile_id) select '${owner}' where not exists(select from public.playbook_records where ${active});
        update public.playbook_records set summary='Initial fictional summary' where ${active};
        insert into public.achievements(record_id,title) select id,t from public.playbook_records
        cross join unnest(array['${sourceOptionLabel}','Repeated award','Repeated award']) t where ${active};
        commit;`);
      expect((await readDurable()).summary).toBe("Initial fictional summary");
    },
    draft:()=>assertM05RecordDraft(page,{sourceOptionLabel,readDurable}),
    async save() {
      const before=await readDurable();
      const other=await page.context().newPage();
      const edit=async (tab:Page,value:string)=>{
        await tab.goto("/record");
        const region=tab.getByRole("region",{name:"My record summary"});
        const box=region.getByLabel("Draft a correction");
        await expect(box).toHaveValue(before.summary);
        await box.fill(value);
        await region.getByRole("button",{name:"Review change"}).click();
        return async ()=>{
          const response=tab.waitForResponse(r=>r.url().endsWith("/api/record/summary") && r.request().method()==="POST");
          await region.getByRole("button",{name:"Confirm and save",exact:true}).click();
          return response;
        };
      };
      try {
        const summary="Confirmed fictional service summary";
        const stale=await edit(other,"Conflicting fictional summary");
        const save=await edit(page,summary);
        const result=await save();
        expect(result.status()).toBe(200);
        const after=await readDurable();
        expect(after).toMatchObject({summary,receipts:before.receipts+1,verification:before.verification});
        expect(after.revision).not.toBe(before.revision);
        const replay=await page.request.post("/api/record/summary",{data:result.request().postDataJSON(),headers:{"x-record-owner":owner}});
        expect(replay.status()).toBe(200);
        expect((await stale()).status()).toBe(409);
        await page.reload();
        await expect(page.getByLabel("Draft a correction")).toHaveValue(summary);
        expect(await readDurable()).toEqual(after);
      } finally {await other.close();}
    },
    async exportRecord(){
      const path="/api/record/export";
      expect((await page.request.get(path,{headers:{"x-record-owner":randomUUID()}})).status()).toBe(403);
      expect((await page.request.get(path+"?all=true")).status()).toBe(400);
      const result=await page.request.get(path);
      expect(result.status()).toBe(200);
      expect(result.headers()["cache-control"]).toContain("no-store");
      expect(result.headers()["content-disposition"]).toContain("playbook-record.json");
      const data=await result.json();
      expect(data).toMatchObject({version:1,summary:(await readDurable()).summary});
      const ids=sql(`select id from public.achievements where deleted_at is null and record_id in
        (select id from public.playbook_records where ${active}) order by id`).split("\n");
      expect(ids.length).toBeGreaterThanOrEqual(3);
      expect(data.achievements.map((row:{sourceId:string})=>row.sourceId)).toEqual(ids);
    },
    async scholarships(){
      const partner=randomUUID();
      sql(`begin;
        insert into public.brand_partners(id,partner_key,name,category) values ('${partner}','${partner}','Fictional sponsor','education');
        insert into public.marketplace_opportunities(partner_id,created_by,opportunity_type,title,description,external_url,eligibility,deadline,status,published_at)
        select '${partner}','${owner}','scholarship',title,'Fictional scholarship for isolated testing','https://sponsor.example.invalid/award',
        '["Fictional grades"]',d,'published',now() from (values ('Future award',current_date+10),('Missing date',null),
        ('Past award',current_date-3),('Today award',current_date)) as cases(title,d);
        commit;`);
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
      await page.getByLabel("Search scholarships").fill("Future award");
      await expect(card("Missing date")).toHaveCount(0);
      const id=sql(`select id from public.marketplace_opportunities where partner_id='${partner}' and title='Future award'`);
      await start("Future award").click();
      await expect(page).toHaveURL(/application-workspaces\?/);
      expect(new URL(page.url()).searchParams.get("opportunityId")).toBe(id);
    }
  };
}
