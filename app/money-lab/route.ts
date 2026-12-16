import {workshopActor} from "@/lib/money-lab/authority";
export async function GET(){
 const actor=await workshopActor().catch(()=>null);
 const headers={"Cache-Control":"private, no-store","Content-Type":"text/html;charset=utf-8","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
 if(!actor)return new Response('<p>Sign in with an eligible Playbook account or check with your facilitator. <a href="/courses/college-application-playbook">Return to course</a></p>',{headers,status:403});
 return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Money Lab • Playbook</title><link rel="stylesheet" href="/money-lab/style.css">
 <style>:root{--mark:url('/assets/playbook-P.png')}input{font:inherit;padding:12px;width:100%;max-width:20em}</style>
 <header><div><strong><i class="mark"></i>PLAYBOOK / MONEY LAB</strong><a style="color:white" href="/courses/college-application-playbook">Return to course</a></div></header>
 <main><article><h1>Money Lab</h1><form id="enter">${actor.host?'<p>Open a room for up to 60 students. Share the code privately. It expires after 15 minutes. The workshop lasts up to two hours.</p><button class="go">Create workshop</button>':'<label>Workshop code from your facilitator<br><input required maxlength="12" autocomplete="off" name="code"></label><button class="go">Join workshop</button>'}</form>
 <p role="alert"></p><button id="resume" hidden>Resume workshop</button></article></main>
 <div id="project" hidden></div><div class="paper"></div>
 <script type="module" src="/money-lab/enter.mjs"></script></html>`,{headers});
}
