// T03 Record/relationship recovery gate. No live connection accepted.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
const hash = x => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const files = {};
function source(name) {
  const text = readFileSync(new URL("../../../../supabase/migrations/" + name + ".sql", import.meta.url),"utf8");
  files[name] = hash(text);
  return text;
}
const graph = source("20260701_playbook_graph").replace("create extension if not exists pgcrypto;","");
const learner = source("202608160022_application_workspace_authority_hardening").split("-- Parent workspace:")[0];
const bootstrap = `
create role anon; create role authenticated;
create schema auth; create schema private;
grant usage on schema auth,private to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create table auth.users(id uuid primary key);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
create table public.profiles(id uuid primary key,role text,profile_mode text,onboarding_completed boolean,is_active boolean,full_name text,first_name text,last_name text,username text,avatar_url text);
create table public.feed_posts(id uuid,visibility text);
alter table public.feed_posts enable row level security;
`;
const seed = `
insert into auth.users values ('${id(1)}'),('${id(2)}'),('${id(3)}'),('${id(4)}');
insert into auth.sessions(id,user_id) values ('${id(101)}','${id(1)}'),('${id(102)}','${id(2)}'),('${id(103)}','${id(3)}'),('${id(104)}','${id(4)}');
insert into profiles(id,role,profile_mode,onboarding_completed,is_active,full_name)
 values ('${id(1)}','scholar','scholar',true,true,'Synthetic One'),('${id(2)}','scholar','scholar',true,true,'Synthetic Two'),('${id(3)}','mentor','mentor',true,true,'Mentor'),('${id(4)}','mentor','mentor',true,true,'Unrelated');
insert into playbook_records(id,profile_id,status,summary,created_at,updated_at) values
 ('${id(11)}','${id(1)}','active','Current','2026-01-01','2026-01-01'),('${id(12)}','${id(1)}','archived','Historical','2025-01-01','2025-01-01'),('${id(13)}','${id(2)}','active','Peer','2026-01-01','2026-01-01');
insert into achievements(id,record_id,title,created_at,updated_at) values ('${id(21)}','${id(11)}','Same Title','2026-01-01','2026-01-01'),('${id(22)}','${id(12)}','Same Title','2025-01-01','2025-01-01'),('${id(23)}','${id(13)}','Same Title','2026-01-01','2026-01-01');
insert into support_relationships(id,scholar_id,supporter_id,supporter_email,relationship,permissions,created_at)
 values ('${id(31)}','${id(1)}','${id(3)}','synthetic@example.invalid','mentor','["support_tasks"]','2026-01-01'),('${id(32)}','${id(2)}','${id(3)}','synthetic@example.invalid','mentor','["support_tasks"]','2026-01-01');
`;
const base = graph + "\n" + source("20260704_support_relationships");
const upgrade = [learner,source("20261118184544_restore_authenticated_learner_policy_helper_execute"),source("202608160014_support_relationship_revocation"),source("202608160039_active_support_scholar_context"),source("202608160053_active_support_scholar_context_definer_surface_hardening"),source("20261021032706_support_relationship_revocation_command"),source("20261214080000_record_summary_command"),source("20261217015500_private_feed_session_revocation"),source("20261217012000_support_context_invalidations"),source("20261223170500_record_session_boundary"),source("20261223171000_record_summary_read")].join("\n");
const grant = "grant select on public.playbook_records,public.achievements,public.support_relationships to authenticated;";
let checks = 0;
async function actor(db,n,fn) {
  await db.exec("set role authenticated");
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[id(n),JSON.stringify({session_id:id(100+n)})]);
    return await fn();
  } finally { await db.exec("reset role"); }
}
async function rows(db,sql,args=[]) { return (await db.query(sql,args)).rows; }
function same(actual,expected,label) { assert.deepEqual(actual,expected,label);checks++; }
async function denied(fn,label) { await assert.rejects(fn,{code:"42501"},label); checks++; }
async function catalog(db) {
  return hash(await rows(db,`select n.nspname,c.relname,c.relrowsecurity,coalesce(jsonb_agg(p.polname order by p.polname) filter(where p.polname is not null),'[]') as policies from pg_class c join pg_namespace n on n.oid=c.relnamespace left join pg_policy p on p.polrelid=c.oid where n.nspname in ('public','private') and c.relname in ('playbook_records','achievements','support_relationships','active_support_scholar_contexts','support_context_invalidations','record_summary_receipts') group by 1,2,3 order by 1,2`));
}
async function stable(db) {
  const r = await rows(db,"select id,profile_id,status,summary from playbook_records order by id");
  same(r.map(x=>x.id),[11,12,13].map(id),"physical record ids");
  same((await rows(db,"select id,record_id from achievements order by id")).map(x=>[x.id,x.record_id]),[[21,11],[22,12],[23,13]].map(p=>p.map(id)),"historical lineage");
  same((await rows(db,"select id from support_relationships order by id")).map(x=>x.id),[31,32].map(id),"relationship ids");
  return hash(r);
}
async function check(db,revoked) {
  await actor(db,1,async()=> {
    same((await rows(db,"select id from public.read_record_summary($1)",[id(1)])).map(x=>x.id),[id(11)],"owner summary");
    await denied(()=>rows(db,"select id from public.read_record_summary($1)",[id(2)]),"foreign summary");
  });
  await actor(db,2,async()=>same((await rows(db,"select id from public.read_record_summary($1)",[id(2)])).map(x=>x.id),[id(13)],"peer summary"));
  await actor(db,4,async()=> {
    same(await rows(db,"select * from public.get_available_support_scholar_contexts()"),[],"unrelated context");
    same(await rows(db,"select * from public.support_relationships"),[],"unrelated relationship");
    await denied(()=>rows(db,"select public.set_active_support_scholar_context($1)",[id(31)]),"unrelated selection");
  });
  await actor(db,3,async()=> {
    same((await rows(db,"select relationship_id from public.get_available_support_scholar_contexts() order by relationship_id")).map(x=>x.relationship_id),(revoked?[32]:[31,32]).map(id),"active relationship scope");
    same((await rows(db,"select relationship_id from public.get_active_support_scholar_context()")).map(x=>x.relationship_id),revoked?[]:[id(31)],"selected context");
    if(revoked) await denied(()=>rows(db,"select public.set_active_support_scholar_context($1)",[id(31)]),"revoked selection");
  });
}
async function snapshot(db) {
 const out = {};
 for(const table of ["public.playbook_records","public.achievements","public.support_relationships","public.active_support_scholar_contexts","public.support_context_invalidations","private.record_summary_receipts"]) {
   out[table] = hash(await rows(db,"select to_jsonb(t)::text as val from "+table+" t order by 1"));
 }
 return out;
}
async function install(legacy) {
 const db = new PGlite();
 try {
 await db.exec(bootstrap+base);
 if(legacy) await db.exec(seed);
 await db.exec(upgrade+grant);
 if(!legacy) await db.exec(seed);
 await stable(db);
 await actor(db,3,()=>rows(db,"select public.set_active_support_scholar_context($1)",[id(31)]));
 await check(db,false);
 const immutable = await stable(db);
 const catalogHash=await catalog(db);
 if(!legacy) return {immutable,catalogHash};
 await actor(db,1,async()=> {
   await rows(db,"select public.correct_record_summary($1,$2,$3,$4,true)",[id(11),"2026-01-01",id(41),"Corrected"]);
   await rows(db,"select * from public.revoke_support_relationship($1)",[id(31)]);
 });
 await check(db,true);
 const original = await snapshot(db);
 await db.exec("checkpoint");
 return {immutable,catalogHash,original,backup:await db.dumpDataDir()};
 } finally {await db.close();}
}
const fresh=await install(false),legacy=await install(true);
same(fresh.immutable,legacy.immutable,"fresh and populated identifiers");
same(fresh.catalogHash,legacy.catalogHash,"catalog parity");
const restored=new PGlite({loadDataDir:legacy.backup});
try {
 same(await snapshot(restored),legacy.original,"snapshot restore (separate instance)");
 same(await catalog(restored),legacy.catalogHash,"restored schema");
 await stable(restored);
 await check(restored,true);
 await actor(restored,1,async()=> {
    same((await rows(restored,"select summary from public.read_record_summary($1)",[id(1)]))[0].summary,"Corrected","corrected summary");
    same((await rows(restored,"select public.correct_record_summary($1,$2,$3,$4,true) as id",[id(11),"2026-01-01",id(41),"Corrected"]))[0].id,id(11),"receipt replay");
 });
 same(await snapshot(restored),legacy.original,"replay must not rewrite historical data");
 console.log(JSON.stringify({gate:"HOLD",checks,scope:"local actual SQL Record/context restore; auth profiles and feed stubs",inputFingerprints:files,catalog:legacy.catalogHash,restored:legacy.original},null,2));
} finally {await restored.close();}
