// Run from the repository root. Only the temporary project has fixture routes.
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const root = mkdtempSync(join(tmpdir(), "compass-local-"));
const out = process.argv[2] || root;
const port = 32197;
const origin = "http://127.0.0.1:" + port;
const actors = ["student","other","revoked","staff","desk","backup","unstaffed","offline",
  "east-bay","berkeley","moved","missing","stale","cohort","conflict","injection","restricted"];
const tokens = Object.fromEntries(actors.map(id => [id, randomUUID()]));
const sessions = Object.fromEntries(actors.map(id => [tokens[id], id]));
function write(file, content) {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root,file), content);
}
mkdirSync(out, { recursive: true });
symlinkSync(resolve("node_modules"), join(root,"node_modules"));
for (const path of ["public/brand/scholar-dashboard","lib","components","tsconfig.json","package.json","app/compass/page.tsx",
  "pbos/generated/security/authority.ts"]) cpSync(path,join(root,path),{recursive:true});
write("next.config.mjs", "export default {devIndicators:false,webpack(c){ c.cache=false; return c }}");
write("lib/supabaseClient.ts", `
export const supabase = {
  auth: {getUser: async () => ({data:{user:{id:"synthetic"}},error:null})},
  from(table:string){
    if(table!=="ag_progress") throw Error("Unexpected source");
    const empty={data:[],error:null};
    return {select:()=>({eq:()=>({...empty,order:()=>empty})})};
  }
};`);
write("app/layout.tsx", `
import {cookies} from "next/headers";
export default async function Layout({children}){
  const key=(await cookies()).get("pilot")?.value;
  const sessions=JSON.parse(process.env.PILOT_TEST_SESSIONS);
  return <html lang="en"><body>{Object.hasOwn(sessions,key) &&
    !["revoked","staff","desk","backup"].includes(sessions[key]) ? children : <p>Sign in required</p>}</body></html>
}`);
write("app/dashboard/page.tsx", `
import Dashboard from "@/components/dashboard/ScholarDashboardExperience";
export default function Page(){return <Dashboard record={null} loading={false} loadError={null}/>}`);
write("app/compass/layout.tsx", `
import StepHelp from "@/components/compass/StepHelp";
export default function Layout({children}){return <><StepHelp/>{children}</>}`);
mkdirSync(join(root,"app/api/compass-help"),{recursive:true});
cpSync("tests/compass-pilot/route.ts",join(root,"app/api/compass-help/route.ts"));
const server = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"),"dev","--webpack",
  "--hostname","127.0.0.1","--port",String(port)],{cwd:root, stdio:"inherit",detached:true,
  env:{PATH:process.env.PATH,HOME:root,PILOT_TEST_ORIGIN:origin,NEXT_TELEMETRY_DISABLED:"1",PILOT_TEST_SESSIONS:JSON.stringify(sessions)}});
let browser;
try {
  for(let i=0;i<120;i++){
    if(server.exitCode!==null) throw Error("Next stopped");
    try { if((await fetch(origin+"/api/compass-help")).status===403) break; } catch {}
    await delay(200);
    if(i===119) throw Error("Local app did not start");
  }
  browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium"});
  const context = await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
  const page = await context.newPage();
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await context.route("**/*",route=>{
    const url = new URL(route.request().url());
    if(url.origin!==origin || /staff|search/.test(url.pathname)){
      errors.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  async function signIn(id){
    await context.addCookies([{url:origin,name:"pilot",value:tokens[id],httpOnly:true,sameSite:"Strict"}]);
  }
  async function api(id,body,path=""){
    const review=body ? (await (await api(id)).json()).review : "";
    const response=await context.request.fetch(origin+"/api/compass-help"+path,{
      method:body?"POST":"GET",headers:{"If-Match":review,Origin:origin,Cookie:"pilot="+tokens[id]},data:body
    });
    assert.match(response.headers()["cache-control"],/no-store/);
    return response;
  }
  const see = text=>page.getByText(text).first().waitFor({timeout:9000});
  const shot = name=>page.locator("section[aria-labelledby=step-title]").screenshot({path:join(out,name+".png")});
  await signIn("student");
  await page.goto(origin+"/dashboard");
  const start = Date.now();
  await page.getByText("Open your Compass plan").click();
  await see(/Ask your school counselor/);
  console.log("Local navigation to visible action (ms)",Date.now()-start);
  await see(/Compass guidance/);
  await see(/Eligibility, prerequisites, costs and deadlines for your class are unverified/);
  assert.equal(await page.getByText("DVC dual enrollment").getAttribute("href"),
    "https://www.dvc.edu/academics/high-school-programs/dual-enrollment");
  assert.equal(await page.getByText("Acalanes counseling and drop-ins").getAttribute("href"),
    "https://ahs.acalanes.k12.ca.us/counseling-college-and-career1/academic-counseling");
  console.log("PASS exact public citations, no eligibility, cost, prerequisite or deadline claim");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await shot("step");
  console.log("PASS signed-in fixture dashboard to Compass at 360px and next action");
  const prompt=page.getByText("Ask about this step");
  await prompt.focus();
  await page.keyboard.press("Enter");
  await see(/AI is off/);
  await page.getByText("Who can help me?").click();
  await prompt.click();
  await page.getByText("Review request").click();
  assert.match(await page.evaluate(()=>document.activeElement.textContent),/Confirm and request/);
  await page.getByText("Cancel").click();
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),"Review request");
  await page.getByText("Review request").click();
  await signIn("other");
  await page.getByText("Confirm and request help").click();
  await see(/couldn’t confirm/);
  await signIn("student");
  await page.reload();
  await see(/Ask your school counselor/);
  console.log("PASS confirmation focus, cancellation focus and session switch");
  assert.deepEqual((await (await api("desk")).json()).requests,[]);
  for(const payload of [{consent:false},{consent:true,transcript:"private"},{consent:true,userId:"other"}])
    assert.equal((await api("student",payload)).status(),403);
  console.log("PASS keyboard, no AI, opt-out, invalid consent, payload minimization");
  await page.getByText("Review request").click();
  await page.getByText("Confirm and request help").click();
  await see(/Recorded in the test queue/);
  await page.reload();
  await see(/Recorded in the test queue/);
  await shot("receipt");
  const receipts=await Promise.all([1,2].map(async()=> (await (await api("student",{consent:true})).json()).receipt));
  assert.ok(receipts[0]);
  assert.equal(receipts[0],receipts[1]);
  for(const role of ["desk","backup"])assert.deepEqual((await (await api(role)).json()).requests,
    [{returnId:"student",topic:"Dual enrollment",receipt:receipts[0]}]);
  console.log("PASS saved receipt, reload, two retries, primary and backup see exactly one minimum request");
  assert.equal((await (await api("other")).json()).receipt,null);
  assert.equal((await api("other",null,"?userId=student")).status(),403);
  for(const id of ["staff","revoked","invalid"]) assert.equal((await api(id)).status(),403);
  await signIn("revoked");
  await page.reload();
  await see("Sign in required");
  console.log("PASS other learner, revoked session, wrong role and unsigned access");
  for(const id of ["east-bay","berkeley","moved","missing","stale","cohort","conflict","injection","restricted"]){
    await signIn(id);
    await page.reload();
    await see("School requirements are unverified.");
    assert.equal((await (await api(id)).json()).card,null);
    assert.doesNotMatch(await page.locator("body").innerText(),/STAFF_SECRET|DVC dual enrollment|Acalanes|Diablo Valley College/);
    if(id==="east-bay" || id==="berkeley"){
      const data=await (await api(id)).json();
      assert.equal(data.staffed,false);
      assert.doesNotMatch(JSON.stringify(data),/csueastbay|berkeley|2\.5|3\.0|DVC|acalanes/i);
      assert.equal((await api(id,{consent:true})).status(),503);
    }
    if(id==="stale") await shot("unverified");
    console.log("PASS withheld",id);
  }
  await signIn("unstaffed");
  await page.reload();
  await see(/No one is staffing/);
  await see("Acalanes counseling and drop-ins");
  await shot("unstaffed");
  assert.equal((await api("unstaffed",{consent:true})).status(),503);
  await signIn("offline");
  await page.reload();
  await page.getByText("Review request").click();
  await page.getByText("Confirm and request help").click();
  await see(/couldn’t confirm/);
  await see(/in person/);
  assert.equal((await (await api("desk")).json()).requests.length,1);
  assert.deepEqual(errors,[]);
  console.log("PASS unstaffed and failed requests, fallback, no unexpected network or browser errors");
} finally {
  await browser?.close();
  if(server.pid && server.exitCode===null) process.kill(-server.pid,"SIGTERM");
  await delay(800);
  rmSync(root,{recursive:true,force:true});
}
