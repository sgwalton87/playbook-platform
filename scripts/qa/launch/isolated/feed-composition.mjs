import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import assert from "node:assert/strict";
const db=new PGlite();
const sql=n=>readFileSync("supabase/migrations/"+n+".sql","utf8");
const [a,b,legacy,pub,priv]=[1,2,3,4,5].map(n=>"00000000-0000-4000-8000-00000000000"+n);
const login=async id=>{await db.exec("reset role");await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,session_id:id})]);await db.exec(id?"set role authenticated":"set role anon")};
const check=async(label,expected)=>{for(const source of ["public.feed_posts","public.get_feed_page(null,null,20)"])assert.deepEqual((await db.query("select id from "+source+" order by id")).rows.map(r=>r.id),expected,label+" "+source); console.log(label,"direct + pager",expected.length)};
try{
const fixture=readFileSync("tests/unit/feed/feed-write-session.test.ts","utf8").split(String.fromCharCode(96))[1];
await db.exec(fixture.replace(/create function private[.]user_block_exists[^;]+;/,"create table public.user_blocks(blocker_id uuid, blocked_user_id uuid);"));
await db.exec("alter table public.feed_posts add column created_at timestamptz default now()");
await db.exec(sql("202608180100_messaging_block_user_authority").match(/create or replace function private[.]user_block_exists[(][^]*?[$][$];/)[0]);
const post=sql("202608170087_feed_create_post_authority");
await db.exec(post.slice(post.indexOf("create policy feed_posts_insert_owner"),post.indexOf("-- Explicit table grants")));
for (const n of ["202608170093_feed_infinite_scroll","20261216214000_feed_withdrawal","20261217015500_private_feed_session_revocation","20261215202000_learner_role_convergence"])await db.exec(sql(n));
await db.query("insert into profiles(id,is_active,onboarding_completed,role) values ($1,true,true,'scholar'),($2,true,true,'mentor')",[a,b]);
await db.exec("insert into auth.sessions select id,id,null from profiles");
await db.query("insert into feed_posts(id,user_id,visibility) values ($1,$2,'public')",[legacy,a]);
for (const n of ["20261223191500_feed_write_session","20261223192100_feed_public_authority"])await db.exec(sql(n));
const grant=()=>db.query("insert into private.feed_public_authority values (gen_random_uuid(),$1,'scholar','adult',now(),now(),now(),now()+interval '1 hour',null)",[a]);
await grant();await login(a);
await db.query("insert into feed_posts(id,user_id,visibility) values ($1,$2,'public'),($3,$2,'private')",[pub,a,priv]);
await check("owner",[legacy,pub,priv]);
await login(null);await check("anonymous",[pub]);
await login(b);await check("mentor",[pub]);
for (const [label,x,y] of [["author blocks",a,b],["reader blocks",b,a]]){
await db.exec("begin;reset role");await db.query("insert into user_blocks values ($1,$2)",[x,y]);await db.exec("set role authenticated");await check(label,[]);await db.exec("rollback");await check("restored",[pub]);}
await db.exec("reset role;update private.feed_public_authority set revoked_at=now();set role authenticated");await check("withdrawn mentor",[]);
await login(null);await check("withdrawn anonymous",[]);
await db.exec("reset role");await grant();await login(b);await check("renewed mentor",[]);await login(null);await check("renewed anonymous",[]);
}finally{await db.close()}
