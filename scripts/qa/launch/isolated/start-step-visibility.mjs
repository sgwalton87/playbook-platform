// Local Chrome only. Synthetic role profiles, navigation, images and safety choices.
// No provider access, live accounts or hosted acceptance. Run from repository root.
import {chromium} from 'playwright';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const bundle=await build({stdin:{contents:`
import {createRoot} from "react-dom/client";
import {getOnboardingSteps} from "./lib/onboarding/engine";
import {PUBLIC_ONBOARDING_ROLES} from "./lib/roles/registry";
window.paths = PUBLIC_ONBOARDING_ROLES.flatMap(role=>getOnboardingSteps(role).map((step,i)=>[role,i,step.id]));
import StartPage from "./app/start/page";
createRoot(document.getElementById("app")).render(<StartPage/>);`,resolveDir:process.cwd(),loader:'tsx'},plugins:[{name:"fixtures",setup(b){
 b.onResolve({filter:/^(next\/image|next\/navigation|@\/lib\/supabaseClient|@\/components\/brand\/PlaybookLogo)$/},args=>({path:args.path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
 export default function Blank(){return null}
 const params=new URLSearchParams(location.search), role=params.get("role");
 const router={replace(){throw new Error("unexpected navigation")}};
 export const useRouter=()=>router,useSearchParams=()=>params;
 const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:{id:"fixture",role,profile_mode:role,onboarding_data:JSON.parse(localStorage.draft||"null")||{onboarding_step_index:Number(params.get("step"))}}}),upsert:async p=>{localStorage.draft=JSON.stringify(p.onboarding_data);return {error:null}}};
 window.choices=[];
 let decision=params.has("accepted")?"accept":"review";
 export const supabase={rpc:async(_,args)=>{
   window.choices.push(args.choice);
   if(args.choice!=="read") decision=args.choice;
   return {data:{role,owner:"fixture",version:args.expected_version,decision,
     at:decision==="review"?null:"2026-12-24T04:00:00Z",
     receipt:decision==="review"?null:decision==="accept"?"11111111-1111-4111-8111-111111111111":"22222222-2222-4222-8222-222222222222"}};
 },from:()=>chain,auth:{getUser:async()=>({data:{user:{id:"fixture"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};
 `}));
}}],bundle:true,write:false,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const binary=process.env.CHROMIUM_PATH;
const browser=await chromium.launch({...(binary?{executablePath:binary}:{channel:'chrome'}),headless:true, args:['--disable-background-networking','--disable-sync','--no-first-run']});
try{
for(const width of [320,390,1280]){
 const page=await browser.newPage({viewport:{width,height:800}});
 page.setDefaultTimeout(10000);
 const errors=[];
 const inspect = async () => page.evaluate(() => [...document.querySelectorAll('button,input:not([hidden]),select,textarea')].filter(el => {
   const box=el.getBoundingClientRect();return box.width>0 && (box.left < -1 || box.right > innerWidth+1);
 }).map(el=>[el.tagName,el.getBoundingClientRect().right]));
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>r.request().url().startsWith('http://localhost/') ? (r.request().resourceType()==="document"?r.fulfill({contentType:"text/html",body:'<!doctype html><style>body{margin:0}*{box-sizing:border-box}</style><div id="app"></div><script src="/bundle.js"></script>'}):r.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text})):r.abort());
 await page.goto("http://localhost/?first=1&role=scholar&step=0");
 const paths=await page.evaluate(()=>window.paths);
 assert.equal(new Set(paths.map(path=>path[0])).size,15,"public role inventory changed");
 assert.equal(paths.length,69,"review changed role-step coverage");
 if(process.argv.includes('--agreements')){
   const button=name=>page.getByRole("button",{name,exact:true});
   const last=new Map(paths.map(([role,i])=>[role,i]));
   for(const [role,i] of last){
     await page.evaluate(()=>localStorage.removeItem("draft"));
     await page.goto("http://localhost/?accepted&first=1&role="+role+"&step="+(i-1));
     await button("Next Play →").press("Enter");
     await button("Withdraw acceptance").waitFor();
     assert.equal(await page.evaluate(()=>document.activeElement.tagName),"H2",role);
     await button("Withdraw acceptance").press("Enter");
     assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),"Keep acceptance",role);
     assert.equal(await button("Finish + Create Profile").isDisabled(),true);
     assert.deepEqual(await inspect(),[],role);
     await page.keyboard.press("Enter");
     await button("Withdraw acceptance").press("Space");
     assert.deepEqual(await page.evaluate(()=>window.choices),["read"]);
     await page.keyboard.press("Tab");
     assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),"Confirm withdrawal",role);
     await page.keyboard.press("Enter");
     await page.getByText(/Safety agreement declined/).waitFor();
     assert.deepEqual(await page.evaluate(()=>window.choices),["read","decline","read"]);
     assert.equal(await button("Finish + Create Profile").isDisabled(),true);
     assert.deepEqual(await inspect(),[],role);
   }
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,roles:last.size,keyboardWithdrawal:"passed"}));
   await page.close();
   continue;
 }
 const failures=[],hidden=[];
 for(const [role,i,id] of paths){
  await page.goto("http://localhost/?first=1&role="+role+"&step="+i);
  await page.getByRole("button",{name:"Save and pause"}).waitFor();
  const bounds=await inspect();
  const layout=await page.evaluate(async ()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const pill=document.querySelector('[aria-current="step"]');
    const box=pill.getBoundingClientRect(), rail=pill.parentElement.getBoundingClientRect();
    return [document.documentElement.scrollWidth,box.left < rail.left-1 || box.right > rail.right+1,pill.textContent]
  });
  if(layout[0]>width || bounds.length) failures.push([role,id,layout[0],bounds.slice(0,2)]);
  if(layout[1]) hidden.push([role,id]);
 }
 console.log(JSON.stringify({width,roles:new Set(paths.map(x=>x[0])).size,steps:paths.length,overflow:failures.length,hidden:hidden.length,examples:failures.slice(0,3),offscreen:hidden.slice(0,3),errors:errors.slice(0,2)}));
 assert.equal(errors.length+failures.length+hidden.length,0);
 await page.close();
}
}finally{await browser.close()}
