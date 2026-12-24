import {chromium} from "playwright";
import {build} from "esbuild";
import assert from "node:assert/strict";
const bundle=await build({stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
import {createRoot} from "react-dom/client";
import Verify from "./app/record/verify/page";
import Seal from "./components/playbook-record/SealPanel";
createRoot(document.getElementById("root")).render(window.owner?<Seal owner="fake"/>:<Verify/>);
`},jsx:"automatic",bundle:true,outdir:"out",write:false,define:{"process.env.NODE_ENV":'"production"'},
plugins:[{name:"offline",setup(b){
 b.onResolve({filter:/^@\/lib\/supabaseClient$/},a=>({path:a.path,namespace:"offline"}));
 b.onLoad({filter:/.*/,namespace:"offline"},()=>({contents:`
 export const supabase={auth:{onAuthStateChange(fn){
 window.eventForTest=fn;fn("INITIAL_SESSION",{user:{id:"first"}});
 return {data:{subscription:{unsubscribe(){}}}};}}};
 `}));
}}]});
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--disable-background-networking"]});
try{
for(const owner of [false,true]){
const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,serviceWorkers:"block"});
page.setDefaultTimeout(5500);
const url="https://fixture.invalid/review";
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
await page.route("**/*",r=>r.request().url()===url?r.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>'}):r.abort());
await page.goto(url+"#invite="+"x".repeat(43));
await page.evaluate(flag=>{
 window.owner=flag; window.calls=[];
 window.fetch=async(url,init)=>{
  if(url!=="/api/record/seal")throw Error("outside fixture");
  const {action}=JSON.parse(init.body);window.calls.push(action);
  const row={signer:"Example Coach",entry:{title:"Synthetic service",name:"Example student",organization:"Test School",hours:1},digest:"a".repeat(64)};
  return Response.json(action==="open"?row:{items:[{...row,id:"test",status:"verified"}],unassigned:[]});
 };
},owner);
for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});
await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".js")).text});
await page.getByText(owner?"Request a Playbook seal":"Review entry",{exact:true}).click();
const title=page.getByText("Synthetic service");
await title.waitFor();
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),375);
if(!owner){
 await page.getByRole("textbox").fill("Example Coach"); await page.getByRole("checkbox").check();
 await page.evaluate(()=>window.eventForTest("SIGNED_IN",{user:{id:"second"}}));
}else{
 assert.equal(await page.locator('input[name=include]').count(),1);
 await page.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));});
}
await title.waitFor({state:"detached"});
assert.equal(await page.locator("form").count(),0);
assert.deepEqual(await page.evaluate(()=>window.calls),owner?["list"]:["open"]);
assert.deepEqual(errors,[]);
console.log(owner?"Scholar history restore cleared digest":"Supervisor account switch cleared signature","375 px, zero writes");
await page.close();
}
}finally{await browser.close()}
