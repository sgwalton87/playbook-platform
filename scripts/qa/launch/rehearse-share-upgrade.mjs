// T03 offline compatibility only. Patch the pending #559 file in a disposable copy.
// The existing main block migration precedes optional media in timestamp order.
// Never rewrite an applied migration or send this fixture to a hosted database.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PGlite} from "@electric-sql/pglite";

const main = "e0205e7009f59ab30e6429f933bea0696c0a473d";
const head = "4121ebdd561829129e4b5d3b8736511affe162b8";
const hash = data => createHash("sha256").update(data).digest("hex");
function migration(rev, file, checksum) {
  const content = execFileSync("git",["show",rev+":supabase/migrations/"+file],{encoding:"utf8"});
  assert.equal(hash(content),checksum,file);
  return content;
}
function shared(file, checksum) {
  const sql = migration(main,file,checksum);
  assert.equal(migration(head,file,checksum),sql);
  return sql;
}
function section(sql, start, end) {
  const from = sql.indexOf(start), to = sql.indexOf(end,from);
  assert.ok(from>=0 && to>from);
  return sql.slice(from,to);
}
const original = shared("202608160069_governed_portfolio_nil_media_kit.sql",
  "64550db3590831cdbbb2e5479f1c57d4b7b169b53becf8bd3928ed5adafe0e51");
const authority = shared("202608180100_messaging_block_user_authority.sql",
  "39245fc38fa90a6f539d07d88d967eed717e1ffeadf751bb6aaaef946d1e404c");
const withdrawal = migration(main,"20261216212200_portfolio_block_withdrawal.sql",
  "ff11ec2c711d7d0bcc407bda7c3f2b7ce0b86e1e78db5d4f4d702b24afe7130a");
const name = "20261222150000_optional_media_summary.sql";
const pending = migration(head,name,"765a37b51af83012b73626ecf2ed5d595a1b78489d1c9d5ec8d403983fc09d94");
const guard = "and not private.user_block_exists(auth.uid(), portfolio_shares.scholar_id)";
function proposed() {
  const temp = mkdtempSync(join(tmpdir(),"qa-share-"));
  try {
    const dir = join(temp,"supabase","migrations");
    mkdirSync(dir,{recursive:true});
    const file = join(dir,name);
    writeFileSync(file,pending);
    const input = readFileSync(new URL("./559-preserve-portfolio-block.patch",import.meta.url));
    execFileSync("git",["apply","--whitespace=error","-"],{cwd:temp,input});
    const result = readFileSync(file,"utf8");
    assert.equal(result.split(guard).length,2);
    assert.equal(result.replace("     "+guard+"\n",""),pending);
    return result;
  } finally { rmSync(temp,{recursive:true,force:true}); }
}
const candidate = proposed();
const fixture = JSON.parse(readFileSync(new URL("./fixtures.json",import.meta.url)));
assert.deepEqual([fixture.A.owner,fixture.B.owner],["a1","b1"]);
const uuid = id => "00000000-0000-4000-8000-0000000000"+id;
const a = uuid(fixture.A.owner), b = uuid(fixture.B.owner);
const setup = `
  create role authenticated;
  create role anon;
  create schema auth;
  create schema private;
  grant usage on schema auth,private to authenticated,anon;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('fixture.uid',true),'')::uuid $$;
  create table profiles(id uuid primary key, full_name text, username text, bio text,
    avatar_url text, cover_url text, nil_instagram text, instagram text, nil_tiktok text,
    tiktok text, nil_twitter text, twitter text, nil_brand_interests text[]);
  create table athlete_profiles(id uuid primary key, scholar_id uuid references profiles,
    sport text, position text, secondary_position text, graduation_year int, highlight_url text);
  create table portfolio_shares(share_id text primary key, scholar_id uuid references profiles,
    status text, target_use text, expires_at timestamptz, packet jsonb);
  create table user_blocks(blocker_id uuid references profiles, blocked_user_id uuid references profiles);
  ${section(original,"create or replace function private.resolve_portfolio_share(","comment on function public.create_nil_media_kit_share")}
  ${section(authority,"create or replace function private.user_block_exists(","create or replace function private.pbos_conversation_peer_id(")}
  revoke all on function private.user_block_exists(uuid,uuid) from public,anon,authenticated;
  insert into profiles(id,full_name) values ('${a}','A'),('${b}','B');
  insert into user_blocks values ('${a}','${b}');
  insert into portfolio_shares values
    (repeat('a',64),'${a}','active','nil',null,'{"include_media_summary":true}'),
    (repeat('b',64),'${b}','active','nil',null,'{}'),
    (repeat('c',64),'${a}','revoked','nil',null,'{}'),
    (repeat('d',64),'${a}','active','nil','2000-01-01 UTC','{}');
`;
async function verify(db,withAlbum=false) {
  await db.transaction(async tx => {
    const resolve = async key => (await tx.query(
      "select scholar,media from public.resolve_portfolio_share($1)",[key.repeat(64)])).rows;
    await tx.exec("set local role authenticated");
    for (const [viewer,own,other] of [[a,"a","b"],[b,"b","a"]]) {
      await tx.query("select set_config('fixture.uid',$1,true)",[viewer]);
      assert.deepEqual(await resolve(other),[]);
      assert.deepEqual(await resolve(own),[{scholar:{displayName:own.toUpperCase()},
        media:withAlbum && own==="a"?{profileMediaCount:1}:{}}]);
    }
    await tx.exec("set local role anon");
    await tx.query("select set_config('fixture.uid','',true)");
    assert.deepEqual(await resolve("b"),[{scholar:{displayName:"B"},media:{}}]);
    for (const key of ["c","d"]) assert.deepEqual(await resolve(key),[]);
  });
}
const definition = async db => (await db.query(
  "select pg_get_functiondef('private.resolve_portfolio_share(text)'::regprocedure) as sql")).rows[0].sql;
// Compare the restored catalog and rows, including privileges on both resolver functions.
async function snapshot(db) {
  const rows = async sql => (await db.query(sql)).rows;
  return hash(JSON.stringify({
    profiles: await rows("select * from profiles order by id"),
    blocks: await rows("select * from user_blocks order by blocker_id, blocked_user_id"),
    shares: await rows("select * from portfolio_shares order by share_id"),
    resolvers: await rows(`select n.nspname, pg_get_functiondef(p.oid) as body, p.proacl::text as acl
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','private') and p.proname='resolve_portfolio_share'
      order by n.nspname, p.oid::regprocedure::text`),
    constraints: await rows(`select conrelid::regclass::text as rel, conname, pg_get_constraintdef(oid) as def
      from pg_constraint where connamespace='public'::regnamespace order by rel, conname`),
  }));
}
let fresh, backup, legacy;
const db = new PGlite();
try {
  await db.exec(setup);
  // Reduced release baseline, then simulated transaction rollback.
  const baseline = await definition(db);
  await db.exec("begin;"+candidate);
  await db.exec("rollback");
  assert.equal(await definition(db),baseline);
  await db.exec(candidate);
  await verify(db);
  fresh = await snapshot(db);
} finally { await db.close(); }
const upgraded = new PGlite();
try {
  await upgraded.exec(setup);
  await upgraded.exec(withdrawal);
  legacy = await snapshot(upgraded);
  backup = await upgraded.dumpDataDir();
  const before = await definition(upgraded);
  assert.ok(before.includes(guard));
  assert.ok(!pending.includes(guard),"Reconcile the patch with the current PR");
  await upgraded.exec("begin;"+candidate);
  assert.ok((await definition(upgraded)).includes(guard));
  await upgraded.exec("rollback");
  assert.equal(await definition(upgraded),before);
  assert.equal(await snapshot(upgraded),legacy);
  await upgraded.exec(candidate);
  assert.equal(await snapshot(upgraded),fresh);
  await verify(upgraded);
  await upgraded.exec(`create table album_media(user_id uuid);
    insert into album_media values ('${a}'),('${b}'),('${b}')`);
  await verify(upgraded,true);
} finally { await upgraded.close(); }
const restored = new PGlite({loadDataDir:backup});
try {
  assert.equal(await snapshot(restored),legacy);
  await restored.exec(candidate);
  await verify(restored);
  assert.equal(await snapshot(restored),fresh);
  console.log(JSON.stringify({fresh,legacy,restoreAndReplay:true,caseId:"T03",main,head,patchedSQL:hash(candidate),
    fixture:"reduced synthetic",releaseBase:true,mainUpgrade:true,rollback:true,
    bilateralBlock:true,optionalMedia:true,expiredAndRevokedDenied:true,gate:"HOLD"}));
} finally { await restored.close(); }
