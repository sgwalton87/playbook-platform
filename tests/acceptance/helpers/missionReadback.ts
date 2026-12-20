import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";
import { assertM05RecordDraft } from "./assertM05RecordDraft";

export function missionChecks(page:Page, owner:string) {
  assertLocalSyntheticAuthTarget();
  if (!process.env.PBOS_QA_JOURNEY_FILE || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:54321" ||
      new URL(page.url()).origin !== "http://127.0.0.1:3000" || !/^[a-f0-9-]{36}$/.test(owner)) throw Error("Isolation required");
  function sql(input:string) {
    return execFileSync("psql",["-X","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres","-qAt","-v","ON_ERROR_STOP=1"],
      {input,env:{NODE_ENV:"test",PATH:process.env.PATH,PGPASSWORD:"postgres"},encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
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
        if(tab===page){
          await region.getByRole("button",{name:"Suggest wording from an achievement"}).click();
          await region.getByLabel("Pick a saved achievement").selectOption({label:sourceOptionLabel});
          await region.getByLabel("Edit suggestion").fill(value);
          await region.getByRole("button",{name:"Use in draft"}).click();
          await expect(box).toHaveValue(value);
          expect(await readDurable()).toEqual(before);
        } else await box.fill(value);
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
        const conflict=other.getByLabel("Draft a correction");
        await expect(conflict).toHaveValue("Conflicting fictional summary");
        await other.getByRole("button",{name:"Use latest summary"}).click();
        await expect(conflict).toHaveValue(summary);
        await page.reload();
        await expect(page.getByLabel("Draft a correction")).toHaveValue(summary);
        expect(await readDurable()).toEqual(after);
      } finally {await other.close();}
    },
  };
}
