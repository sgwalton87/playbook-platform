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
const bundle=await build({
 stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
 import {createRoot} from "react-dom/client";
 import Feed from "./app/feed/page";
 import Story from "./app/story/[id]/page";
 import News from "./components/public/PublicNewsFeed";
 createRoot(document.getElementById("root")).render(window.surface==="owner"?<Feed/>:window.surface==="news"?<News/>:<Story/>);
 `},jsx:"automatic",bundle:true,write:false,define:{"process.env":"{}","process.env.NODE_ENV":'"production"'},
 plugins:[{name:"isolated",setup(b){
 b.onResolve({filter:/^(next\/(navigation|link|image)|@\/lib\/supabaseClient)$/},a=>({path:a.path,namespace:"offline"}));
 b.onLoad({filter:/.*/,namespace:"offline"},a=>{
 if(a.path==="next/navigation")return {contents:'const router={};export const useRouter=()=>router,usePathname=()=>location.pathname,useParams=()=>({id:window.story});'};
 if(a.path==="next/link")return {loader:"tsx",resolveDir:process.cwd(),contents:'export default function Link({href,children}){return <a href={href}>{children}</a>}'};
 if(a.path==="next/image")return {contents:'export default function Image(){return null}'};
 return {contents:`
 export const supabase={
 auth:{getUser:async()=>({data:{user:window.surface==="owner"?{id:window.owner}:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
 rpc:async(name,args)=>({data:await window.ask(name,args)}),
 from:table=>({data:[],select(){return this},eq(k,v){this[k]=v;return this},in(){return this},order(){return this},like(){return this},limit(){return this},async single(){return {data:{id:window.owner,role:"scholar",is_active:true,onboarding_completed:true}}},async maybeSingle(){return {data:await window.ask("read",{id:this.id})}}})
 };`};
 });
 }}]});
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--disable-background-networking"]});
const errors=[],calls=[];
try{
 const pageFor=async surface=>{
 const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,serviceWorkers:"block"});
 page.setDefaultTimeout(8000);
 const url="https://fixture.invalid/"+surface;
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>r.request().url()===url?r.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>'}):r.abort());
 await page.exposeFunction("ask",async(name,args)=>{calls.push([surface,name]);return db.transaction(tx=>run(tx,surface==="owner",name,args))});
 await page.goto(url);
 await page.evaluate(opts=>Object.assign(window,opts)&&null,{surface,owner,story});
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 await page.getByText(body,{exact:true}).waitFor();
 console.log(surface,"content visible; viewport widths",await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]));
 return page;
 };
 const author=await pageFor("owner");
 await author.getByPlaceholder(/Share progress/).fill("Fictional unsent draft");
 const reader=await pageFor("reader");
 const news=await pageFor("news");
 await author.getByRole("button",{name:"Manage public Feed consent"}).click();
 await author.getByRole("button",{name:"Withdraw Feed consent"}).click();
 await author.getByText(/Feed consent withdrawn/).waitFor();
 const start=Date.now();
 const times=await Promise.all([reader,news].map(async page=>{
 await page.getByText(body,{exact:true}).waitFor({state:"detached",timeout:36000});
 return Date.now()-start;
 }));
 await reader.getByText("This story is not public").waitFor();
 assert.equal(await author.getByPlaceholder(/Share progress/).inputValue(),"Fictional unsent draft");
 assert.equal(await author.getByText(body,{exact:true}).count(),1);
 assert.equal(await reader.getByRole("link",{name:/Public News Feed/}).getAttribute("href"),"/news");
 assert.equal(calls.filter(c=>c[1]==="withdraw_feed_consent").length,1);
 assert.equal(calls.filter(c=>c[0]==="reader"&&c[1]==="read").length,1);
 assert.equal(calls.filter(c=>c[0]==="news"&&c[1]==="get_feed_page").length,1);
 assert.deepEqual(errors,[]);
 console.log("PASS synthetic consent removed once, owner text preserved, no reload, story and news disappearance ms",times);
} catch(e){console.log(errors,calls.slice(-12));throw e}finally{await browser.close();await db.close()}
