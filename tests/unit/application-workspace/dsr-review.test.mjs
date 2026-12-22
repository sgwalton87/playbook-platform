// @vitest-environment node
import {PGlite} from "@electric-sql/pglite";
import {pgcrypto} from "@electric-sql/pglite/contrib/pgcrypto";
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {it} from "vitest";

it("repairs media links and queues only authorized DSR requests once",async()=>{
const db=new PGlite({extensions:{pgcrypto}});
const sql=name=>fs.readFileSync("supabase/migrations/"+name+".sql","utf8");
const owner="12345678-1234-4123-9123-123456789abc";
const media="select * from public.create_nil_media_kit_share('{\"include_bio\":true}'::jsonb,now()+interval '30 days')";
const review=(submit=true)=>"select public.dsr_review('"+owner+"',"+submit+") as r";
try{
await db.exec(`create schema extensions; create extension pgcrypto with schema extensions;
create role authenticated;create role anon;create schema auth;create schema private;
grant usage on schema private to authenticated;
create function auth.uid() returns uuid language sql as $$ select '${owner}'::uuid $$;
create function private.current_user_is_onboarded_learner() returns boolean language sql as $$select true$$;
create table public.profiles(id uuid,full_name text,username text,is_active boolean);
insert into public.profiles values ('${owner}','Sample',null,true);
create table public.portfolio_shares(share_id text,scholar_id uuid,scholar_name text,target_use text,packet jsonb,status text,expires_at timestamptz,created_at timestamptz default now());`);
await db.exec(sql("202608160069_governed_portfolio_nil_media_kit").split('create or replace function private.revoke_portfolio_share')[0]);
await db.exec(sql("20261220092000_back_office").split('create function private.office_v1')[0]);
await assert.rejects(db.query(media),/gen_random_bytes/);
await db.exec(sql("20261222092000_media_kit_random_source"));
await db.exec(sql("20261222092500_dsr_review_intake"));
await db.exec("set role anon");
await assert.rejects(db.query(review()),/permission denied/);
await db.exec("set role authenticated");
const result=await db.query(media);
assert.match(result.rows[0].share_id,/^[0-9a-f]{64}$/);
await assert.rejects(db.query(media.replace("include_bio","private_data")),/unsupported/);
assert.equal((await db.query(review(false))).rows[0].r.state,null);
await assert.rejects(db.query(review().replace('12345678','43215678')),e=>e.code==='42501');
let r=(await db.query(review())).rows[0].r;
assert.equal(r.state,"Open");
assert.deepEqual((await db.query(review())).rows[0].r,r);
await db.exec("reset role");
assert.equal((await db.query("select count(*)::int n from private.office_history")).rows[0].n,1);
await db.exec("update private.office_cases set state='Resolved'");
assert.equal((await db.query(review(false))).rows[0].r.state,'Resolved');
await db.exec("update public.profiles set is_active=false");
await assert.rejects(db.query(review()),e=>e.code==='42501');
} finally{await db.close()}
},30000);
