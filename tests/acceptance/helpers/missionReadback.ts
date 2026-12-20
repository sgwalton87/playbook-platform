import { readFile } from "node:fs/promises";
import { buildScholarRecord } from "@/lib/scholar/record";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";
import { assertM05RecordDraft } from "./assertM05RecordDraft";

export function missionChecks(page:Page, owner:string, secondOwner:()=>Promise<string>,
  createIssuer:()=>Promise<{issuer:string;decide:(id:string,approve:boolean)=>Promise<void>}>) {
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
    async revoke(){
      const created=await page.request.post("/api/portfolio/shares",{data:{targetUse:"nil",packet:{include_bio:true}}});
      expect(created.status()).toBe(201);
      const id=(await created.json()).share.share_id;
      expect(id).toMatch(/^[a-f0-9]{64}$/);
      const guest=await page.context().browser()!.newContext();
      try {
        const viewer=await guest.newPage();
        const origin=new URL(page.url()).origin;
        await guest.route("**/*",route=>[origin,process.env.NEXT_PUBLIC_SUPABASE_URL].includes(new URL(route.request().url()).origin)
          ? route.continue():route.abort());
        expect((await guest.request.get(origin+"/api/record/export",{maxRedirects:0})).status()).toBe(401);
        await viewer.goto(origin+"/portfolio/"+id);
        await expect(viewer.getByRole("heading",{name:/Partner Media Kit/})).toBeVisible();
        await page.goto("/recruiting/nil/media-kit");
        const item=page.getByRole("article").filter({has:page.locator('a[href="/portfolio/'+id+'"]')});
        await item.getByRole("button",{name:"Revoke",exact:true}).click();
        await expect(page.getByText(/Share revoked. Its public URL no longer resolves/)).toBeVisible();
        await viewer.reload();
        await expect(viewer.getByRole("heading",{name:"Portfolio unavailable"})).toBeVisible();
        await expect(viewer.getByRole("heading",{name:/Partner Media Kit/})).toHaveCount(0);
      } finally {await guest.close();}
    },
    async standing(){
      // Historical fixtures exercise only the owner projection. No staff session, notice or decision switch.
      const target=randomUUID(), sibling=randomUUID(), issuer=randomUUID(), steward=randomUUID();
      const name="Fictional twin credential";
      const rewards=()=>sql(`select json_build_array((select json_agg(r order by id) from public.reward_events r),
        (select json_agg(c order by id) from public.coin_ledger c),(select json_agg(b order by id) from public.achievement_badges b))`);
      sql(`insert into public.learning_credentials(id,user_id,credential_name,course_slug)
        select case when row_number() over(order by slug)=1 then '${target}' else '${sibling}' end::uuid,
        '${owner}','${name}',slug from public.learning_courses where status='published' order by slug limit 2;
        insert into public.achievement_badges(user_id,badge_key,badge_name,description,source_type,source_id)
        select user_id,'fixture','Fictional course badge','Fixture','course',course_slug from public.learning_credentials where id='${target}';
        insert into credential_governance.credential_issuer_bindings values ('${target}','${issuer}');`);
      const before=rewards();
      for(const version of [0,1,2]){
        const withdrawn=version===1;
        if(version){
          const proposal=randomUUID();
          sql(`begin;
            insert into credential_governance.decision_proposals
              (id,credential_id,proposed_by,revision,expected_version,evidence_ref,policy_version,notice_delivered_at,response_due_at,action,reason)
              values ('${proposal}','${target}','${steward}',1,${version-1},gen_random_uuid(),'fixture-only',now()-interval '2 days',
              now()-interval '1 day',${withdrawn?"'withdraw','duplicate_issuance'":"'restore','appeal_upheld'"});
            insert into credential_governance.credential_decisions
              (credential_id,version,request_id,proposal_id,proposal_revision,issuer_id,course_slug,proposer_id,reviewer_id,evidence_ref,policy_version,action,reason)
              select c.id,${version},gen_random_uuid(),p.id,p.revision,'${issuer}',c.course_slug,p.proposed_by,gen_random_uuid(),p.evidence_ref,
              p.policy_version,p.action,p.reason from credential_governance.decision_proposals p join public.learning_credentials c
              on c.id=p.credential_id where p.id='${proposal}';
            commit;`);
        }
        for(const path of ["/api/record/export","/api/record/learning"]){
          const response=await page.request.get(path);
          expect(response.status()).toBe(200);
          const {credentials}=await response.json();
          const certificates=credentials.map((row:{sourceId:string;name:string;standing:string})=>({
            id:row.sourceId,certificate_name:row.name,standing:row.standing
          }));
          const resume=buildScholarRecord({profile:{id:owner,first_name:"Fictional"},certificates}).ai.resume;
          expect(resume.certificates.filter((label:string)=>label===name)).toHaveLength(withdrawn?1:2);
          expect(credentials).toEqual(expect.arrayContaining([
            expect.objectContaining({sourceId:target,standing:withdrawn?"withdrawn":"active",standingVersion:version}),
            expect.objectContaining({sourceId:sibling,standing:"active",standingVersion:0})]));
        }
        const evidence=await page.request.get("/api/scholarships/evidence",{headers:{"x-record-owner":owner}});
        expect(evidence.status()).toBe(200);
        const projection=await evidence.json();
        expect(projection.badges.includes("Fictional course badge")).toBe(!withdrawn);
        expect(projection.credentials.filter((label:string)=>label===name)).toHaveLength(withdrawn?1:2);
        for(const [path,selector] of [["/certificates","article"],["/transcript","tr"]]){
          await page.goto(path);
          const rows=page.locator(selector).filter({hasText:name});
          await expect(rows).toHaveCount(2);
          await expect(rows.filter({hasText:"Withdrawn"})).toHaveCount(withdrawn?1:0);
        }
        for (const [path,button,status] of [
          ["/transcript","Preview transcript (PDF)","Withdrawn at load"],
          ["/record","Preview my Scholar Record (PDF)","Withdrawn in this snapshot"]
        ]){
          await page.goto(path);
          await page.getByRole("button",{name:button,exact:true}).click();
          const dialog=page.getByRole("dialog");
          await expect(dialog).toContainText(name);
          await expect(dialog).toContainText("does not verify current standing");
          expect((await dialog.innerText()).includes(status)).toBe(withdrawn);
          const [download]=await Promise.all([page.waitForEvent("download"),dialog.locator("a[download]").click()]);
          expect((await readFile(await download.path())).subarray(0,5).toString()).toBe("%PDF-");
          await dialog.getByText("Close",{exact:true}).click();
        }
        await page.goto("/badges");
        const badge=page.getByRole("article").filter({hasText:"Fictional course badge"});
        await expect(badge).toContainText(withdrawn?"Certificate withdrawn.":"Certificate active at load.");
        await badge.getByRole("link",{name:"View course"}).click();
        await expect(page.getByText(withdrawn?"Credential withdrawn":"Credential issued",{exact:true}).first()).toBeVisible();
        await page.goto("/courses");
        await expect(page.getByText("Credential withdrawn",{exact:true})).toHaveCount(withdrawn?1:0);
        await expect(page.getByText("Credential earned",{exact:true})).toHaveCount(withdrawn?1:2);
        expect(rewards()).toBe(before);
      }
    },
    async issuer(){
      const {issuer,decide}=await createIssuer();
      if(!/^[a-f0-9-]{36}$/.test(issuer) || issuer===owner) throw Error("Distinct issuer required");
      const scope=randomUUID(),evidence=randomUUID();
      sql(`begin;
        insert into public.profiles(id,role) values ('${issuer}','mentor') on conflict(id) do nothing;
        insert into public.evidence(id,achievement_id,title)
        select '${evidence}',id,'Fictional issuer decision' from public.achievements
        where record_id in (select id from public.playbook_records where ${active}) and title='Repeated award' order by id limit 1;
        insert into private.record_issuer_scopes(id,issuer,evidence_id,evidence_revision,achievement_revision,expires_at)
        select '${scope}','${issuer}',e.id,e.updated_at,a.updated_at,now()+interval '1 hour'
        from public.evidence e join public.achievements a on a.id=e.achievement_id where e.id='${evidence}';
        commit;`);
      await decide(scope,true);
      const check=async(path:string,issued:boolean)=>{
        await page.goto(path);
        if(path==="/compass") await page.getByRole("button",{name:"Review achievement evidence"}).click();
        const buttons=page.getByRole("button",{name:"Check evidence for Repeated award"});
        await expect(buttons).toHaveCount(2);
        for (const n of [0,1]) await buttons.nth(n).click();
        await expect(page.getByText("No current issuer verification for this achievement.",{exact:true})).toHaveCount(issued?1:2);
        await expect(page.getByText(/Fictional issuer decision · Issued/)).toHaveCount(issued?1:0);
      };
      for(const path of ["/record","/compass"]) await check(path,true);
      await decide(scope,false);
      for(const path of ["/record","/compass"]) await check(path,false);
    },
    async isolation(){
      const other=await secondOwner();
      if(!/^[a-f0-9-]{36}$/.test(other) || other===owner) throw Error("Invalid identity");
      sql(`begin;
        insert into public.profiles(id,role) values ('${other}','scholar') on conflict(id) do nothing;
        with r as (insert into public.playbook_records(profile_id,summary) values ('${other}','Other private content') returning id)
        insert into public.achievements(record_id,title) select id,'Other private content' from r;
        insert into public.achievements(record_id,title) select id,'Paged award '||n from public.playbook_records
          cross join generate_series(1,101) n where ${active};
        insert into public.student_activities(student_id,activity_name,reflection) values
          ('${owner}','Fictional activity','Excluded reflection'),('${other}','Other private content',null);
        insert into public.ag_progress(user_id,subject,subject_name) values
          ('${owner}','Fictional subject','Example'),('${other}','Other private content','Example');
        insert into public.achievement_badges(user_id,badge_key,badge_name,description,source_type,source_id)
          values ('${other}','other','Other private content','Example','event','example');
        insert into public.learning_credentials(user_id,course_slug,credential_name)
          select '${other}',slug,'Other private content' from public.learning_courses limit 1;
        commit;`);
      const path="/api/record/export";
      expect((await page.request.get(path,{headers:{"x-record-owner":other}})).status()).toBe(403);
      const response=await page.request.get(path,{headers:{"x-record-owner":owner}});
      expect(response.status()).toBe(200);
      const data=await response.json();
      expect(JSON.stringify(data)).not.toMatch(/Other private content|Excluded reflection/);
      for (const [key,table,condition] of [
        ["achievements","achievements",`deleted_at is null and record_id in(select id from public.playbook_records where ${active})`],
        ["activities","student_activities",`student_id='${owner}'`],
        ["requirements","ag_progress",`user_id='${owner}'`],
        ["credentials","learning_credentials",`user_id='${owner}'`],
        ["badges","achievement_badges",`user_id='${owner}'`],
      ]){
        const ids=sql(`select id from public.${table} where ${condition} order by id`).split("\n");
        expect(ids[0]).toBeTruthy();
        expect(data[key].map((row:{sourceId:string})=>row.sourceId)).toEqual(ids);
      }
      expect(data.achievements.length).toBeGreaterThan(100);
    },
  };
}
