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
create table auth.users(id uuid primary key,email text);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
create table public.profiles(id uuid primary key,role text,profile_mode text,onboarding_completed boolean,is_active boolean,full_name text,first_name text,last_name text,username text,avatar_url text);
create table public.feed_posts(id uuid,visibility text);
alter table public.feed_posts enable row level security;
`;
const base = graph + "\n" + source("20260704_support_relationships");
const upgrade = [learner,source("20261118184544_restore_authenticated_learner_policy_helper_execute"),source("202608160014_support_relationship_revocation"),source("202608160039_active_support_scholar_context"),source("202608160053_active_support_scholar_context_definer_surface_hardening"),source("20261021032706_support_relationship_revocation_command"),source("20261214080000_record_summary_command"),source("20261217015500_private_feed_session_revocation"),source("20261217012000_support_context_invalidations"),source("20261223170500_record_session_boundary"),source("20261223171000_record_summary_read")].join("\n");
const grant = "grant select on public.playbook_records,public.achievements,public.support_relationships to authenticated;";

const db = new PGlite();
const sql=n=>readFileSync(new URL(n,import.meta.url),"utf8");
try{
 await db.exec(bootstrap+base);
 await db.exec(sql("record-relationship-seed.sql"));
 await db.exec(upgrade+grant);
 await db.exec(sql("record-relationship-exercise.sql"));
 await db.exec(sql("record-relationship-check.sql"));
 const result=(await db.exec(sql("record-relationship-snapshot.sql"))).at(-1);
 assert.equal(result.rows.length,1);
 console.log("Hosted fixture SQL validated on same SQL slice",result.rows);
 await db.exec("checkpoint");
 const backup=await db.dumpDataDir();
 const restored=new PGlite({loadDataDir:backup});
 try {
 await restored.exec(sql("record-relationship-check.sql"));
 const readback=(await restored.exec(sql("record-relationship-snapshot.sql"))).at(-1);
 assert.equal(readback.rows.length,1);
 assert.deepEqual(result.rows,readback.rows);
 console.log("Hosted SQL snapshot comparison passed in separate local instance");
 } finally { await restored.close(); }
} finally {await db.close();}
