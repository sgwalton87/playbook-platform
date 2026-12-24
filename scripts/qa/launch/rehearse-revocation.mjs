// M09 / T03. Closed in-memory drill, never a live restore handler.
// Private disposable fixture. A writer exits before an independent reader opens the journal.
// No external processor, managed backup or production durability claim.
import {PGlite} from "@electric-sql/pglite";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync, readFileSync, rmSync, statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

const head = "4121ebdd561829129e4b5d3b8736511affe162b8";
const hash = value => createHash("sha256").update(value).digest("hex");
function sql(name, expected) {
  const bytes = execFileSync("git", ["show", head + ":supabase/migrations/" + name + ".sql"]);
  assert.equal(hash(bytes), expected, name);
  return bytes.toString();
}
const migrations = [
  sql("20260704_application_toolkit_persistence","4e194c9ad63d48c0cb96720a1cc6e77af8eff5321ae3522b5081d62797ee913b"),
  sql("202608160025_portfolio_recommender_authority_hardening","7f6d2dc08831fe1f109e39a7d9fea031f3ae0adfb3dc2f2e79e592da1aa1b27c"),
  sql("202608160069_governed_portfolio_nil_media_kit","64550db3590831cdbbb2e5479f1c57d4b7b169b53becf8bd3928ed5adafe0e51"),
  sql("20261222150000_optional_media_summary","765a37b51af83012b73626ecf2ed5d595a1b78489d1c9d5ec8d403983fc09d94")
];
const f = JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url)));
assert.deepEqual([f.A.owner,f.B.owner],["a1","b1"]);
const uuid = id => "00000000-0000-4000-8000-0000000000" + id;
const owner = uuid(f.A.owner), peer = uuid(f.B.owner);
const first = "a".repeat(64), second = "b".repeat(64), control = "c".repeat(64);

// Auth identities and profile tables are synthetic. Share schema, policies and RPCs are pinned SQL.
const setup = `
  create role authenticated;
  create role anon;
  create schema auth;
  create schema private;
  grant usage on schema private,auth to authenticated,anon;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('fixture.uid',true),'')::uuid $$;
  create function private.current_user_is_onboarded_learner() returns boolean
    language sql stable as $$ select auth.uid() is not null $$;
  create table profiles(id uuid primary key, full_name text, username text, bio text,
    avatar_url text, cover_url text, nil_instagram text, instagram text, nil_tiktok text,
    tiktok text, nil_twitter text, twitter text, nil_brand_interests text[]);
  create table athlete_profiles(id uuid primary key, scholar_id uuid references profiles,
    sport text, position text, secondary_position text, graduation_year int, highlight_url text);
`;
async function seed(db) {
  await db.exec(setup);
  for (const migration of migrations) await db.exec(migration);
  for (const [id, name, links] of [[owner,"A",[first,second]],[peer,"B",[control]]]) {
    await db.query("insert into profiles(id,full_name,bio) values ($1,$2,'private')",[id,name]);
    for (const key of links)
      await db.query(`insert into portfolio_shares(scholar_id,scholar_name,share_id,target_use,packet)
        values ($1,$2,$3,'nil','{"include_media_summary":true}')`,[id,name,key]);
  }
}
async function asUser(tx,id) {
  await tx.query("select set_config('fixture.uid',$1,true)",[id ?? ""]);
  await tx.exec(id ? "set local role authenticated" : "set local role anon");
}
async function revoke(tx,key) {
  return (await tx.query("select public.revoke_portfolio_share($1) as changed",[key])).rows[0].changed;
}
async function visible(tx,key) {
  return (await tx.query("select scholar from public.resolve_portfolio_share($1)",[key])).rows;
}
async function readback(tx, active) {
  await asUser(tx,null);
  for (const key of [first,second])
    assert.deepEqual(await visible(tx,key), active ? [{scholar:{displayName:"A"}}] : []);
  assert.deepEqual(await visible(tx,control),[{scholar:{displayName:"B"}}]);
  await asUser(tx,peer);
  assert.deepEqual((await tx.query("select share_id,status from portfolio_shares")).rows,
    [{share_id:control,status:"active"}]);
}
async function statuses(tx) {
  await asUser(tx,owner);
  return (await tx.query("select share_id,status from portfolio_shares order by share_id")).rows;
}
const source = new PGlite();
let backup, journal, expected, backupId;
try {
  await seed(source);
  await source.transaction(async tx => {
    await asUser(tx,peer);
    assert.equal(await revoke(tx,first),false);
    await readback(tx,true);
  });
  backup = await source.dumpDataDir();
  journal = await source.transaction(async tx => {
    await asUser(tx,owner);
    for (const key of [first,second]) assert.equal(await revoke(tx,key),true);
    await readback(tx,false);
    return statuses(tx);
  });
  assert.deepEqual(journal,[first,second].map(share_id => ({share_id,status:"revoked"})));
  backupId = hash(new Uint8Array(await backup.arrayBuffer()));
  const encoded = JSON.stringify({head,owner,backupId,journal});
  expected = hash(encoded);
  journal = null;
  journal = recoverJournal(encoded, expected, backupId);
} finally { await source.close(); }

// No caller-provided paths, credentials or records. Only synthetic entries go to disk.
function recoverJournal(encoded, pin, snapshot) {
  const dir = mkdtempSync(join(tmpdir(),"m09-replay-"));
  const path = join(dir,"withdrawals.json");
  const writer = `const fs=require("node:fs");
    fs.writeFileSync(process.argv[1],fs.readFileSync(0),{flag:"wx",mode:0o600,flush:true});`;
  const reader = `const fs=require("node:fs");
    process.stdout.write(fs.readFileSync(process.argv[1]));`;
  function open(bytes, expectedSnapshot) {
    assert.equal(hash(bytes),pin,"journal mismatch");
    const record = JSON.parse(bytes);
    assert.equal(record.head,head);
    assert.equal(record.owner,owner);
    assert.equal(record.backupId,expectedSnapshot,"wrong snapshot");
    return record.journal;
  }
  try {
    execFileSync(process.execPath,["-e",writer,path],{input:encoded,env:{}});
    assert.equal(statSync(path).mode & 0o077,0);
    const bytes = execFileSync(process.execPath,["-e",reader,path],{env:{}});
    assert.throws(()=>open(bytes.subarray(0,-1),snapshot),/journal mismatch/);
    assert.throws(()=>open(bytes,hash("other backup")),/wrong snapshot/);
    return open(bytes,snapshot);
  } finally {
    rmSync(dir,{recursive:true});
  }
}

// Never expose the restored instance. Check completeness before replay and actual visibility
// before commit. An interrupted batch must roll back rather than partially reopen the fixture.
const restored = new PGlite({loadDataDir:backup});
async function replay(entries, interrupt=false) {
  assert.equal(hash(JSON.stringify({head,owner,backupId,journal:entries})),expected,"journal mismatch");
  return restored.transaction(async tx => {
    await asUser(tx,owner);
    let changes = 0;
    for (const entry of entries) {
      if (await revoke(tx,entry.share_id)) changes++;
      if (interrupt) throw Error("synthetic interruption");
    }
    assert.deepEqual(await statuses(tx),entries);
    await readback(tx,false);
    return changes;
  });
}
try {
  await restored.transaction(tx => readback(tx,true));
  await assert.rejects(replay(journal.slice(1)),/journal mismatch/);
  await assert.rejects(replay([journal[0],{...journal[1],share_id:control}]),/journal mismatch/);
  await assert.rejects(replay(journal,true),/synthetic interruption/);
  await restored.transaction(tx => readback(tx,true));
  assert.equal(await replay(journal),2);
  assert.equal(await replay(journal),0);
  await restored.transaction(tx => readback(tx,false));
  console.log(JSON.stringify({head,caseId:"T03",mission:"M09",engine:"PGlite",
    staleLinksObserved:2,omissionRejected:true,substitutionRejected:true,interruptionRolledBack:true,
    revokedAfterReplay:2,retryChanges:0,peerPreserved:true,source:"synthetic",journal:"disposable-file",writerExited:true,separateReader:true,wrongBackupRejected:true,
    truncatedJournalRejected:true,providerEvidence:false,gate:"HOLD"}));
} finally { await restored.close(); }
