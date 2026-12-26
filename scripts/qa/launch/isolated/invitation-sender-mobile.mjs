// From the repo root, run with node. No Next server, provider, mail or database.
import { chromium } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";


const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import {createRoot} from "react-dom/client";
    import Center from "./components/invitations/InvitationCenter";
    import "./app/globals.css";
    createRoot(document.getElementById("root")).render(<Center/>);
  ` },
  jsx: "automatic", bundle: true, write: false, outfile: "sender.js",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [{name:"plain-link", setup(builder) {
    builder.onResolve({filter:/^next\/link$/}, () => ({path:"link",namespace:"fixture"}));
    builder.onLoad({filter:/.*/,namespace:"fixture"}, () => ({resolveDir:process.cwd(),loader:"tsx",
      contents:"export default function Link(props){return <a {...props}/>;}"}));
  }}],
});
const origin = "https://sender.invalid";
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),
  args:["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND"],
});
try {
  for (const width of [320,390,430,1280]) {
    const page = await browser.newPage({viewport:{width,height:812},hasTouch:true,isMobile:width<600,
      serviceWorkers:"block",offline:true});
    page.setDefaultTimeout(3500);
    const errors = [], writes = [], issues = [];
    const row = { id:"11111111-1111-4111-8111-111111111111",invitee_email:"fixture@example.invalid",
      invitee_name:"Fictional"+"Supporter".repeat(6),relationship:"college_admissions",
      status:"pending",invite_code:"ABCDEF123456" };
    let created=false, failOnce=false;
    page.on("pageerror", e=>errors.push(e.name));
    page.on("dialog", dialog=>dialog.accept());
    await page.route("**/*",async route=>{
      const req=route.request();
      if(req.url()===origin+"/invitations" && req.method()==="GET") return route.fulfill({contentType:"text/html",
        body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'});
      if(req.url()===origin+"/api/invitations/manage" && req.method()==="GET"){
        if(failOnce){failOnce=false;return route.fulfill({status:503,json:{}});}
        return route.fulfill({json:{authorized:true,invitations:created?[row]:[]}});
      }
      if(req.url()===origin+"/api/invitations/send" && req.method()==="POST"){
        const draft=req.postDataJSON();
        writes.push("create");
        created=true;
        return route.fulfill({status:202,json:{ok:true,invitation:{...draft,id:row.id,status:"pending"},
          deliveryStatus:"failed",email:{url:origin+"/invite/"+"b".repeat(64)}}});
      }
      if(req.url()===origin+"/api/invitations/manage" && req.method()==="POST" &&
          req.postDataJSON().action==="withdraw" && req.postDataJSON().invitationId===row.id){
        writes.push("withdraw");
        row.status="withdrawn";
        row.invite_code=null;
        failOnce=true;
        return route.fulfill({json:{ok:true}});
      }
      errors.push("unexpected request");
      return route.abort();
    });
    await page.goto(origin+"/invitations");
    await page.addStyleTag({content:outputFiles.find(f=>f.path.endsWith(".css")).text});
    await page.addScriptTag({content:outputFiles.find(f=>f.path.endsWith(".js")).text});
    async function geometry(step){
      const metrics=await page.evaluate(()=>({
        overflow:Math.max(document.documentElement.scrollWidth-innerWidth,...Array.from(document.querySelectorAll("main, form, section, strong, button, a")).map(e=>Math.ceil(e.getBoundingClientRect().right-innerWidth))),
        shortTargets:Array.from(document.querySelectorAll("button, a, input, select")).filter(
          element=>element.getBoundingClientRect().height<44).map(element=>element.tagName),
      }));
      if(metrics.overflow>0 || metrics.shortTargets.length) issues.push({step,...metrics});
    }
    await page.getByLabel("Invitee name").fill(row.invitee_name);
    await page.getByLabel("Invitee email").fill(row.invitee_email);
    await page.locator("#support-role").selectOption(row.relationship);
    await page.getByText("Selected role: College Admissions").waitFor();
    await geometry("form");
    await page.getByText("Send Support Network invitation").tap();
    await page.getByText("Open invitation link").waitFor();
    await geometry("pending");
    await page.getByText("Withdraw pending request").tap();
    await page.getByText("Check invitations").waitFor();
    assert.equal(await page.locator('a[href^="/invite/"]').count(),0);
    assert.equal(await page.getByText("ABCDEF123456").count(),0);
    await geometry("unconfirmed");
    await page.getByText("Check invitations").tap();
    await page.getByText(/withdrawn/).waitFor();
    await geometry("withdrawn");
    assert.deepEqual(writes,["create","withdraw"]);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,issues,actions:writes.length}));
    if(issues.length) process.exitCode=1;
    await page.close();
  }
} finally {await browser.close();}
