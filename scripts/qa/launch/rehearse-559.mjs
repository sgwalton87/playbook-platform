// T03 rehearsal only. No URL, persistent data directory, external SQL or registry writes.
import {PGlite} from "@electric-sql/pglite";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";

const head = "4121ebdd561829129e4b5d3b8736511affe162b8";
const base = "385b165067e7f8837c6ea23b38ca31b3d21a18b3";
const digest = text => createHash("sha256").update(text).digest("hex");
const fixtures = JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url)));
assert.deepEqual([fixtures.A.owner, fixtures.B.owner], ["a1", "b1"]);
function load(rev, file, expected) {
  const bytes = execFileSync("git", ["show", rev + ":supabase/migrations/" + file]);
  assert.equal(digest(bytes), expected, file);
  return bytes.toString();
}
const legacy = load(base, "202608160069_governed_portfolio_nil_media_kit.sql",
  "64550db3590831cdbbb2e5479f1c57d4b7b169b53becf8bd3928ed5adafe0e51");
const start = legacy.indexOf("create or replace function private.resolve_portfolio_share(");
const end = legacy.indexOf("comment on function public.create_nil_media_kit_share", start);
assert.ok(start > 0 && end > start);
const upgrade = load(head, "20261222150000_optional_media_summary.sql",
  "765a37b51af83012b73626ecf2ed5d595a1b78489d1c9d5ec8d403983fc09d94") +
  load(head, "20261222150100_activity_store_presence.sql",
  "13b957e3076ce3c9a0d24a11140dccf6e50e567e3977cf8191b112933a4b4b46");

// Reduced tables model only the dependencies of the two production SQL functions.
const setup = `
  create role anon;
  create role authenticated;
  create schema private;
  grant usage on schema private to anon, authenticated;
  create table profiles(id text primary key, full_name text, username text, bio text,
    avatar_url text, cover_url text, nil_instagram text, instagram text, nil_tiktok text,
    tiktok text, nil_twitter text, twitter text, nil_brand_interests text[]);
  create table athlete_profiles(id text primary key, scholar_id text references profiles,
    sport text, position text, secondary_position text, graduation_year int, highlight_url text);
  create table portfolio_shares(share_id text primary key, scholar_id text references profiles,
    status text, target_use text, expires_at timestamptz, packet jsonb);
  alter table portfolio_shares enable row level security;
  grant select on portfolio_shares to authenticated;
  create policy own on portfolio_shares for select to authenticated
    using (scholar_id=current_setting('fixture.owner',true));
`;
const seed = `
  insert into profiles(id, full_name, bio) values ('a1','Synthetic A','private'),('b1','Synthetic B','private');
  insert into portfolio_shares values
    (repeat('a',48),'a1','active','nil',null,'{"include_media_summary":true}'),
    (repeat('b',48),'b1','revoked','nil',null,'{}'),
    (repeat('c',48),'a1','active','nil','2000-01-01 UTC','{}');
`;
const baseline = setup + legacy.slice(start,end);
const all = async (db,sql) => (await db.query(sql)).rows;
async function snapshot(db) {
  const data = [];
  for (const table of ["profiles","athlete_profiles","portfolio_shares"])
    data.push(await all(db,"select * from " + table + " order by 1"));
  const schema = [];
  for (const sql of [
    `select c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod) as type,
       a.attnotnull,a.attidentity,a.attgenerated,a.attacl,pg_get_expr(d.adbin,d.adrelid) as default_expr
       from pg_attribute a join pg_class c on c.oid=a.attrelid
       left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
       where c.relnamespace='public'::regnamespace and c.relkind in ('r','p')
         and a.attnum>0 and not a.attisdropped order by 1,2`,
    "select schemaname,tablename,policyname,roles,cmd,qual,permissive,with_check from pg_policies where schemaname='public' order by 2,3",
    "select indexdef from pg_indexes where schemaname='public' order by 1",
    "select conrelid::regclass::text,conname,convalidated,pg_get_constraintdef(oid) as def from pg_constraint where connamespace='public'::regnamespace order by 1,2",
    "select relname,relacl,relrowsecurity,relforcerowsecurity from pg_class where relnamespace='public'::regnamespace order by 1",
    "select pg_get_functiondef(oid) as def,proacl from pg_proc where pronamespace in ('private'::regnamespace,'public'::regnamespace) order by 1"
  ]) schema.push(await all(db,sql));
  return {rows:digest(JSON.stringify(data)), schema:digest(JSON.stringify(schema))};
}
async function boundaries(db) {
  await db.exec("set role authenticated");
  for (const [id, count] of [["a1",2],["b1",1]]) {
    await db.exec("set fixture.owner='" + id + "'");
    assert.deepEqual(await all(db,"select scholar_id from portfolio_shares"),
      Array.from({length:count},()=>({scholar_id:id})));
  }
  await db.exec("reset role; set role anon");
  assert.deepEqual(await all(db,`select * from public.resolve_portfolio_share(repeat('b',48))
    union all select * from public.resolve_portfolio_share(repeat('c',48))`),[]);
  await assert.rejects(all(db,"select * from portfolio_shares"),{code:"42501"});
  await db.exec("reset role");
}
const media = "select scholar,media from public.resolve_portfolio_share(repeat('a',48))";
const presence = "select public.record_activity_store_absent() as absent";
async function validateUpgrade(db, before) {
  await db.exec(upgrade);
  const after = await snapshot(db);
  assert.equal(after.rows,before.rows);
  assert.notEqual(after.schema,before.schema);
  await verifyInstalled(db,after);
  return after;
}
async function verifyInstalled(db, after) {
  await boundaries(db);
  await db.exec("set role anon");
  assert.deepEqual(await all(db,media),[{scholar:{displayName:"Synthetic A"},media:{}}]);
  await assert.rejects(all(db,presence),{code:"42501"});
  await db.exec("reset role; set role authenticated");
  assert.deepEqual(await all(db,presence),[{absent:true}]);
  await db.exec("reset role");
  await db.exec(`begin;
    create table student_activities(id int);
    create table album_media(user_id text);
    insert into album_media values ('a1'),('b1'),('b1');
    set local role authenticated;`);
  assert.deepEqual(await all(db,presence),[{absent:false}]);
  assert.deepEqual(await all(db,media),[{scholar:{displayName:"Synthetic A"},media:{profileMediaCount:1}}]);
  await db.exec("rollback");
  assert.deepEqual(await snapshot(db),after);
}

// A clean install must work before any learner exists. Seed only after both migrations.
async function verifyFresh(expected) {
  const fresh = new PGlite();
  try {
    await fresh.exec(baseline);
    await fresh.exec(upgrade);
    assert.equal((await snapshot(fresh)).schema, expected.schema);
    await fresh.exec(seed);
    assert.deepEqual(await snapshot(fresh),expected);
    await verifyInstalled(fresh,expected);

    // Detect a change that leaves all existing rows, keys and function bodies intact.
    await fresh.exec("begin; alter table portfolio_shares alter column status set default 'revoked'");
    const drift = await snapshot(fresh);
    assert.equal(drift.rows,expected.rows);
    assert.notEqual(drift.schema,expected.schema);
    await fresh.exec("rollback");
    assert.deepEqual(await snapshot(fresh),expected);
  } finally { await fresh.close(); }
}
async function rehearse() {
  const source = new PGlite();
  let backup, before, after;
  try {
    await source.exec(baseline + seed);
    await boundaries(source);
    // Confirm this is the old bug, so an accidentally upgraded fixture cannot pass.
    await assert.rejects(all(source,media),{code:"42P01",message:/album_media/});
    before = await snapshot(source);
    backup = await source.dumpDataDir();
    await source.exec("begin;" + upgrade);
    assert.deepEqual(await all(source,presence),[{absent:true}]);
    await source.exec("rollback");
    assert.deepEqual(await snapshot(source),before);
    after = await validateUpgrade(source,before);
  } finally { await source.close(); }
  await verifyFresh(after);
  const restored = new PGlite({loadDataDir:backup});
  try {
    assert.deepEqual(await snapshot(restored),before);
    await boundaries(restored);
    await assert.rejects(all(restored,presence),{code:"42883"});
    assert.deepEqual(await validateUpgrade(restored,before),after);
  } finally { await restored.close(); }
  console.log(JSON.stringify({caseId:"T03",head,base,engine:"in-memory PGlite",fixture:"reduced",
    before,after,freshParity:true,columnDriftDetected:true,transactionRollback:true,restoreAndReplay:true,scope:"two migrations only",
    gate:"HOLD",hostedParity:"unverified"}));
}
await rehearse();
