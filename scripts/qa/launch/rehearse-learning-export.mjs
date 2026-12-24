// T03 preparation only. Exercise the actual export projections across the main → #559 gap.
// In-memory only. No URL, shared database, connected registry run or acceptance writes.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";

const main = "e0205e7009f59ab30e6429f933bea0696c0a473d";
const head = "4121ebdd561829129e4b5d3b8736511affe162b8";
const fixture = JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url)));
const [first, second] = fixture.credentials;
assert.deepEqual([fixture.A.owner, fixture.B.owner, first.id, second.id, fixture.withdraw],
  ["a1","b1","cred-a","cred-b",first.id]);
assert.equal(first.title, second.title);
assert.notEqual(first.course, second.course);
const sha = value => createHash("sha256").update(value).digest("hex");
const read = (rev,path) => execFileSync("git",["show",rev+":"+path],{encoding:"utf8"});
function migration(name, expected, shared=true) {
  const path = "supabase/migrations/"+name+".sql";
  const sql = read(head,path);
  assert.equal(sha(sql),expected,name);
  if (shared) assert.equal(read(main,path),sql,name);
  else assert.equal(execFileSync("git",["ls-tree","--name-only",main,"--",path],{encoding:"utf8"}),"");
  return sql;
}
const learning = migration("202608160033_canonical_learning_schema",
  "8e8625ed4f6604a68385253dd3fdede6c665e091e41d5f3d65e0f02de065a574");
const rewards = migration("20260704_coin_ledger_reward_events",
  "2759c82624868bad93edceb4bfe8279a15f79b0865c424f3cc92b4ac2e4ec2ab");
const visibility = migration("20261222031500_learning_credential_visibility",
  "63be8cd8c0a8d4a2fbe1d0a0049b83387e2b2fa9867b6e606273e488f0f17b32");
const view = migration("20261222110000_resume_learning_proof",
  "ef8d359a666e12b486ecea224636289c17330c9ac90e8f60aee18deec8ca1016",false);
const route = "app/api/record/export/route.ts";
const oldColumns = "id,credential_name,issued_at,course_slug";
const newColumns = oldColumns+",issuer,outcome,verification";
for (const rev of [main,head]) {
  const code = read(rev,route);
  assert.ok(code.includes('read("learning_credentials","'+oldColumns+'","user_id",owner)'));
  assert.equal(code.includes('read("resume_learning_proof","'+newColumns+'","user_id",owner)'),rev===head);
}
function between(sql, start, stop) {
  const i = sql.indexOf(start), j = sql.indexOf(stop,i);
  assert.ok(i>=0 && j>i);
  return sql.slice(i,j);
}
// Reduced Auth and profile dependencies. Keep the original learning tables and withdrawal policies.
const baseline = `
  create role authenticated;
  create role anon;
  create schema auth;
  grant usage on schema auth to authenticated;
  create function auth.uid() returns uuid language sql stable as
    $$select current_setting('fixture.owner',true)::uuid$$;
  create table public.profiles(id uuid primary key);
  ${between(learning,"create table if not exists public.learning_courses","grant select on public.learning_courses")}
  ${between(rewards,"create table if not exists public.reward_events","alter table public.coin_ledger")}
  alter table public.reward_events enable row level security;
  grant select on public.reward_events,public.learning_credentials,public.achievement_badges to authenticated;
  create policy rewards_owner on public.reward_events for select to authenticated
    using (scholar_id=(select auth.uid()));
  ${between(learning,'create policy "Users view own learning credentials"','drop policy if exists "Authenticated can view active store products"')}
  ${visibility}
`;
const uuid = n => "00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const A=uuid(1), B=uuid(2);
async function seed(db) {
  await db.query("insert into profiles values ($1),($2)",[A,B]);
  for (const c of [first,second]) {
    await db.query("insert into learning_courses(slug,title,description,pillar,certificate_name) values ($1,$2,'test','test',$2)",
      [c.course,c.title]);
  }
  for (const [id,owner,c] of [[11,A,first],[12,A,second],[13,B,first]]) {
    await db.query(`insert into learning_credentials(id,user_id,course_slug,credential_name,issued_at,evidence)
      values ($1,$2,$3,$4,$5,'{"completed_modules":1,"required_modules":1}')`,
      [uuid(id),owner,c.course,c.title,c.date+"T00:00:00Z"]);
    await db.query(`insert into achievement_badges(user_id,badge_key,badge_name,description,source_type,source_id)
      values ($1,'course-complete','Studio','test','course',$2)`,[owner,c.course]);
    await db.query(`insert into reward_events(scholar_id,event_type,source_id,processed)
      values ($1,'course.completed',$2,$3)`,[owner,c.course,c.verified]);
  }
}
const current = "select "+newColumns+" from public.resume_learning_proof order by id";
const legacy = "select "+oldColumns+" from public.learning_credentials order by id";
const rows = async (db,sql) => (await db.query(sql)).rows;
async function fingerprint(db) {
  const tables = ["learning_credentials","achievement_badges","reward_events"];
  const values = [];
  for (const table of tables) values.push(await rows(db,"select * from "+table+" order by id"));
  assert.deepEqual(values.map(v=>v.length),[3,3,3]);
  return sha(JSON.stringify(values));
}
async function check(db, installed, withdrawn) {
  await db.exec("set role authenticated");
  for (const owner of [A,B]) {
    await db.query("select set_config('fixture.owner',$1,false)",[owner]);
    // Omit the owner filter so the fixture policies must isolate the two accounts.
    const old = await rows(db,legacy);
    assert.deepEqual(old.map(r=>r.id),owner===B?[uuid(13)]:withdrawn?[uuid(12)]:[uuid(11),uuid(12)]);
    if (!installed) {
      await assert.rejects(rows(db,current),{code:"42P01",message:/resume_learning_proof/});
      continue;
    }
    const expected = owner===A && withdrawn ? [] : [{
      ...old[0],issuer:"Playbook Learning",outcome:"completed",verification:"current"
    }];
    assert.deepEqual(await rows(db,current),expected);
  }
  await db.exec("reset role");
}
async function rehearse() {
  const source = new PGlite();
  let backup, checkpoint;
  try {
    await source.exec(baseline);
    await seed(source);
    await check(source,false,false);
    const original = await fingerprint(source);
    await source.exec("begin;"+view);
    await check(source,true,false);
    await source.exec("rollback");
    await check(source,false,false);
    assert.equal(await fingerprint(source),original);

    // Synthetic final disposition predates the backup. Never undo a withdrawal to roll back the app.
    await source.query("update learning_credentials set revoked_at='2026-12-22 UTC' where id=$1",[uuid(11)]);
    checkpoint = await fingerprint(source);
    assert.notEqual(checkpoint,original);
    await check(source,false,true);
    backup = await source.dumpDataDir();
    await source.exec(view);
    await check(source,true,true);
    assert.equal(await fingerprint(source),checkpoint);
  } finally { await source.close(); }

  const restored = new PGlite({loadDataDir:backup});
  try {
    assert.equal(await fingerprint(restored),checkpoint);
    await check(restored,false,true);
    await restored.exec(view);
    await check(restored,true,true);
    assert.equal(await fingerprint(restored),checkpoint);
  } finally { await restored.close(); }
  console.log(JSON.stringify({caseId:"T03",main,head,checkpoint,missingView:"42P01",
    oldProjectionCompatible:true,withdrawalPreserved:true,restoreAndReplay:true,
    fixture:"reduced learning SQL, two synthetic owners",gate:"HOLD",hostedParity:"unverified"}));
}
await rehearse();
