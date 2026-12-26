// @vitest-environment node
import { chromium } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ current: { user: null, supabase: null } as unknown }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: async () => auth.current }));
import { GET as loadAchievements } from "@/app/api/record/achievements/route";
import { GET as loadEvidence } from "@/app/api/record/evidence/route";

const migration = (file: string) => readFileSync("supabase/migrations/" + file + ".sql", "utf8");
const fixtureOrigin = "https://compass-m19.invalid";

// This fixture deliberately mocks signed-in identity and the HTTP-to-PGlite adapter only.
// The browser uses the actual Compass page; both evidence handlers and the issuer
// decision functions are exercised without intercepting their authorization results.
it.skipIf(!process.env.M19_BROWSER_PROOF)("checks current evidence from Compass after an issuer withdraws it", async () => {
  const [owner, issuer, record, achievement, evidence, scope] = Array.from({length:6}, () => crypto.randomUUID());
  const db = new PGlite();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth; create schema private;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table profiles(id uuid primary key,is_active boolean default true,role text,profile_mode text,onboarding_completed boolean default true);
      insert into profiles(id,role) values ('${owner}','scholar'),('${issuer}','mentor');
      grant select on profiles to authenticated;
    `);
    await db.exec(migration("20260701_playbook_graph").replace("create extension if not exists pgcrypto;", ""));
    const signature = "create or replace function private.current_user_is_onboarded_learner()";
    const learner = migration("202608160022_application_workspace_authority_hardening").split(signature)[1].split("$$;")[0];
    await db.exec(signature + learner + "$$;");
    for (const file of [
      "20261214080000_record_summary_command", "20261214160000_record_claim_profile_retention",
      "20261214200000_record_evidence_authority", "20261214210000_current_achievement_evidence",
      "20261214231000_assigned_record_decisions",
    ]) await db.exec(migration(file));
    await db.exec(`
      insert into playbook_records(id,profile_id) values ('${record}','${owner}');
      insert into achievements(id,record_id,title) values ('${achievement}','${record}','Art portfolio');
      insert into evidence(id,achievement_id,title) values ('${evidence}','${achievement}','Reviewed fictional exhibit');
      insert into verifications(achievement_id,status,verified_by) values ('${achievement}','verified','${issuer}');
      insert into private.record_issuer_scopes(id,issuer,evidence_id,evidence_revision,achievement_revision,expires_at)
        select '${scope}','${issuer}',e.id,e.updated_at,a.updated_at,now()+interval '1 hour'
        from evidence e join achievements a on a.id=e.achievement_id;
      grant select on evidence,achievements,playbook_records to authenticated;
    `);
    const as = (actor: string, sql: string, values: unknown[] = []) => db.transaction(async tx => {
      await tx.query("select set_config('test.uid',$1,true)", [actor]);
      await tx.exec("set local role authenticated");
      return (await tx.query(sql, values)).rows;
    });
    const decide = (approve: boolean) => as(issuer, "select public.decide_record_evidence($1,$2)", [scope, approve]);
    await decide(true);
    auth.current = { user: { id: owner }, supabase: {
      from(table: string) {
        if (table === "profiles") {
          return { select: () => ({ eq: (_key: string, id: string) => ({
            maybeSingle: async () => ({ data: (await as(owner,
              "select id,is_active,role,profile_mode,onboarding_completed from profiles where id=$1", [id]))[0], error: null }),
          }) }) };
        }
        if (table !== "achievements") throw Error("Unexpected fixture table");
        let scopedOwner = ""; let cursor: string | undefined;
        const query = {
          select: () => query,
          eq: (column: string, value: string) => { if (column === "playbook_records.profile_id") scopedOwner = value; return query; },
          is: () => query, order: () => query, limit: () => query,
          gt: (_key: string, value: string) => { cursor = value; return query; },
          then: (resolve: (x: unknown) => unknown, reject: (x: unknown) => unknown) =>
            as(owner, `select a.id,a.title,a.category,a.description,a.created_at,a.updated_at
              from achievements a join playbook_records r on r.id=a.record_id
              where r.profile_id=$1 and r.status='active' and r.deleted_at is null and a.deleted_at is null
              and ($2::uuid is null or a.id > $2) order by a.id limit 101`, [scopedOwner, cursor ?? null])
              .then(data => resolve({data,error:null}), reject),
        };
        return query;
      },
      async rpc(name: string, {target}: {target: string}) {
        expect(name).toBe("current_achievement_evidence");
        return { data: await as(owner, "select * from public.current_achievement_evidence($1)", [target]), error: null };
      },
    } };
    const bundle = await build({
      stdin: {
        contents: 'import {createRoot} from "react-dom/client";import Page from "./app/compass/page";import {RecordOwner} from "./components/compass/RecordOwner";createRoot(document.getElementById("fixture")).render(<RecordOwner.Provider value={{id:' + JSON.stringify(owner) + ',hide:()=>{throw Error("Unexpected identity change")}}}><Page/></RecordOwner.Provider>);',
        resolveDir: process.cwd(), loader: "tsx",
      },
      bundle: true, write: false, jsx: "automatic",
      plugins: [{ name: "synthetic-session", setup(plugin) {
        plugin.onResolve({filter:/^(@\/lib\/supabaseClient|next\/link)$/}, args => ({path: args.path, namespace:"fixture"}));
        plugin.onLoad({filter:/.*/,namespace:"fixture"}, args => ({
          resolveDir: process.cwd(),
          contents: args.path === "next/link"
            ? 'import {createElement} from "react"; export default function Link({href,children}) {return createElement("a",{href},children);}'
            : `export const supabase={
                auth:{getUser:async()=>({data:{user:{id:${JSON.stringify(owner)}}},error:null})},
                from:()=>({select:()=>({eq:async()=>({data:[{subject:"science",subject_name:"Science",years_completed:1,current_course:"Biology"}],error:null})})}),
                rpc:async()=>({data:{dueAt:null,checkedAt:new Date().toISOString()},error:null})
              };`,
        }));
      } }],
    });
    browser = await chromium.launch({headless:true, executablePath:process.env.M19_CHROMIUM_PATH});
    const page = await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(8000);
    const checked: {status:number; titles:string[]; cache:string|null}[] = [];
    await page.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== fixtureOrigin) return route.abort();
      if (url.pathname === "/compass") return route.fulfill({contentType:"text/html",body:"<!doctype html><div id='fixture'></div>"});
      if (!["/api/record/achievements","/api/record/evidence"].includes(url.pathname)) return route.abort();
      const handler = url.pathname.endsWith("/evidence") ? loadEvidence : loadAchievements;
      const result = await handler(new Request(url, {headers:request.headers()}));
      const body = await result.text();
      if (handler === loadEvidence) checked.push({status:result.status,
        titles:(JSON.parse(body).items ?? []).map((item:{title:string})=>item.title), cache:result.headers.get("cache-control")});
      await route.fulfill({status:result.status, headers:Object.fromEntries(result.headers.entries()), body});
    });
    await page.goto(fixtureOrigin + "/compass");
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText("Why this recommendation?", {exact:true}).first().click();
    await page.getByText("Limited: some inputs are missing.").first().waitFor();
    await page.getByText("Trust and verification evidence", {exact:true}).first().waitFor();
    expect(await page.locator("details[open] time").count()).toBe(1);
    expect(await page.locator("details[open] time").getAttribute("datetime")).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await page.getByText("Guidance version", {exact:true}).first().waitFor();
    await page.getByRole("link", {name:"Review currently available Record evidence"}).first().click();
    await page.getByRole("button", {name:"Review achievement evidence"}).click();
    const recheck = page.getByRole("button", {name:"Check evidence for Art portfolio"});
    await recheck.click();
    await page.getByText(/Reviewed fictional exhibit/).waitFor();
    await decide(false);
    await recheck.click();
    await page.getByText("No current issuer verification for this achievement.").waitFor();
    expect(await page.getByText(/Reviewed fictional exhibit/).count()).toBe(0);
    expect(checked).toEqual([
      {status:200,titles:["Reviewed fictional exhibit"],cache:"private, no-store"},
      {status:200,titles:[],cache:"private, no-store"},
    ]);
  } finally {
    await browser?.close();
    await db.close();
  }
}, 60000);
