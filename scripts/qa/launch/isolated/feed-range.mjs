import { chromium } from "playwright";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
const db=new PGlite();
const owner="00000000-0000-4000-8000-000000000001";
const story="00000000-0000-4000-8000-000000000002";
const body="Fictional science fair";
const sql=n=>readFileSync("supabase/migrations/"+n+".sql","utf8");
const fixture=readFileSync("tests/unit/feed/feed-write-session.test.ts","utf8").split(String.fromCharCode(96))[1];
await db.exec(fixture);
await db.exec("alter table public.feed_posts add column body text");
const post=sql("202608170087_feed_create_post_authority");
await db.exec(post.slice(post.indexOf("create policy feed_posts_insert_owner"),post.indexOf("-- Explicit table grants")));
for(const n of ["202608170093_feed_infinite_scroll","20261216214000_feed_withdrawal","20261217015500_private_feed_session_revocation","20261215202000_learner_role_convergence","20261223191500_feed_write_session","20261223192100_feed_public_authority","20261223201500_feed_consent_withdrawal","20261223211700_public_story_read"]) await db.exec(sql(n));
await db.query("insert into profiles(id,is_active,onboarding_completed) values($1,true,true)",[owner]);
await db.query("insert into auth.sessions values($1,$1,null)",[owner]);
await db.query("insert into private.feed_public_authority values(gen_random_uuid(),$1,'scholar','adult',now(),now(),now(),now()+interval '1 hour',null)",[owner]);
async function run(tx,actor,name,args={}){
 await tx.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(actor?{sub:owner,session_id:owner}:{})]);
 await tx.exec(actor?"set local role authenticated":"set local role anon");
 const scalar=async(q,params=[])=> (await tx.query(q,params)).rows[0].v;
 if(name==="seed")return tx.query("insert into feed_posts(id,user_id,visibility,body) values($1,$2,'public',$3)",[story,owner,body]);
 if(name==="get_feed_page")return (await tx.query("select * from public.get_feed_page(null,null,20)")).rows;
 if(name==="can_publish_feed_publicly")return scalar("select public.can_publish_feed_publicly() v");
 if(name==="is_public_feed_story")return scalar("select public.is_public_feed_story($1,$2) v",[args.story_id,args.expected_author]);
 if(name==="my_shareable_feed_stories")return scalar("select public.my_shareable_feed_stories($1) v",[args.story_ids]);
 if(name==="current_public_feed_ids")return scalar("select public.current_public_feed_ids($1) v",[args.story_ids]);
 if(name==="feed_consent_for_withdrawal")return scalar("select public.feed_consent_for_withdrawal($1) v",[args.expected_owner]);
 if(name==="withdraw_feed_consent")return scalar("select public.withdraw_feed_consent($1,$2) v",[args.expected_owner,args.expected_decision]);
 if(name==="get_public_member_identities")return [];
 if(name==="read")return (await tx.query("select * from feed_posts where id=$1 and visibility='public' and moderation_state='visible'",[args.id])).rows[0]||null;
 throw Error(name);
}
await db.transaction(tx=>run(tx,true,"seed"));
const url="/api/social/media/"+story;
await db.exec("alter table public.feed_posts add column media_type text,add column media_url text,add column image_url text");
await db.query("update feed_posts set media_type='image', image_url=$1 where id=$2",[url,story]);
const scoped=(actor,name,args)=>db.transaction(tx=>run(tx,actor,name,args));
const bundle=await build({entryPoints:["app/api/social/media/[id]/route.ts"],platform:"node",bundle:true,write:false,format:"esm",
 define:{"process.env.NEXT_PUBLIC_SUPABASE_URL":'"https://fixture.invalid"',"process.env.SUPABASE_SERVICE_ROLE_KEY":'"synthetic-inert"'},
 plugins:[{name:"offline",setup(b){
 b.onResolve({filter:/^(server-only|@\/lib\/supabase\/server)$/},args=>({path:args.path,namespace:"offline"}));
 b.onLoad({filter:/.*/,namespace:"offline"},args=>({contents:args.path==="server-only"?"":'export const createServerSupabaseClient=async()=>globalThis.fakeDB'}));
 }}]});
globalThis.fakeDB={
 from:()=>({select(){return this},eq(key,value){this[key]=value;return this},async maybeSingle(){return {data:await scoped(false,"read",{id:this.id})}}}),
 rpc:async(name,args)=>({data:await scoped(false,name,args)})
};
const {GET}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
let storage=0,canceled=0;
const decision=await scoped(true,"feed_consent_for_withdrawal",{expected_owner:owner});
assert.ok(decision);
const started=Promise.withResolvers(),resume=Promise.withResolvers();
globalThis.fetch=async(location,opts)=>{
  assert.equal(location.origin,"https://fixture.invalid");
  assert.equal(opts.headers.Range,"bytes=0-2");
  storage++;
  if(storage===2){started.resolve();await resume.promise}
  const bytes=storage===1?"abc":new ReadableStream({cancel(){canceled++}});
  return new Response(bytes,{status:206,headers:{"content-type":"image/png","content-range":"bytes 0-2/12"}});
};
const get=()=>GET(new Request("https://fixture.invalid"+url,{headers:{range:"bytes=0-2"}}),{params:Promise.resolve({id:story})});
try{
 const first=await get();assert.equal(first.status,206);assert.equal(await first.text(),"abc");
 const pending=get();
 await Promise.race([started.promise,pending.then(()=>{throw Error("Unexpected early answer")})]);
 assert.equal(await scoped(true,"withdraw_feed_consent",{expected_owner:owner,expected_decision:decision}),true);
 resume.resolve();
 const denied=await pending;
 assert.equal(denied.status,404);assert.equal(await denied.text(),"");assert.equal(canceled,1);
 assert.equal(denied.headers.has("content-range"),false);
 assert.equal((await get()).status,404);
 await db.query("insert into private.feed_public_authority values(gen_random_uuid(),$1,'scholar','adult',now(),now(),now(),now()+interval '1 hour',null)",[owner]);
 assert.equal((await get()).status,404);assert.equal(storage,2);
 console.log("PASS local route + disposable SQL + fake storage: control 206, paused then withdrawn 404, bytes 0, canceled 1, later 404, renewal 404, storage requests 2");
}finally{await db.close()}
