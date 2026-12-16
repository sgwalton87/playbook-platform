import {randomBytes} from "node:crypto";

// Token stays in the fragment until posted to our own API. No app shell, analytics or tracking pixels.
export function GET(){
 if(process.env.WORKSHOP_FINANCE!=="enabled")return new Response(null,{status:404});
 const nonce=randomBytes(18).toString("base64");
 return new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1">
 <title>Workshop proposal · Playbook Series Inc.</title>
 <style nonce="${nonce}">body{background:#edf3f6;color:#102a45;font:17px/1.55 system-ui;margin:0}main{margin:5vh auto;background:white;max-width:500px;padding:clamp(20px,5vw,42px);border-top:6px solid #fb923c;border-radius:18px}small{font-weight:800;letter-spacing:.12em;color:#126352}h1{line-height:1.1}button,select,input{display:block;width:100%;box-sizing:border-box;padding:14px;font:inherit;border:1px solid #567;border-radius:12px;margin:6px 0 18px}button{background:#096451;color:white;font-weight:bold;cursor:pointer}output{font-weight:bold}</style>
 <main><small>PLAYBOOK SERIES INC.</small><h1>Propose a workshop fee</h1><p id="context"></p><p role="status" id="msg">Checking invitation…</p>
 <form hidden><label>How would you like to propose your fee?<select name="kind"><option value="rate">Fee per workshop</option><option value="honorarium">One honorarium for the full series</option></select></label>
 <label>Amount in US dollars<input name="amount" inputmode="decimal" required maxlength="16" pattern="[0-9]+([.][0-9]{1,2})?"></label>
 <output></output><p>Review the total before submitting. You can make one offer. A signed agreement confirms your booking. No payment is taken here.</p>
 <button>Submit my offer</button></form></main>
 <script nonce="${nonce}">
 const token=location.hash.slice(1),form=document.querySelector('form'),msg=document.querySelector('#msg'),context=document.querySelector('#context'),button=form.querySelector('button');
 async function api(action){
  const r=await fetch('/api/workshop-finance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,token,kind:form.elements.kind.value,amount:form.elements.amount.value})});
  if(!r.ok)throw Error();return r.json()
 }
 api('guest').then(x=>{
  context.textContent=x.org+' · '+x.title+' · '+x.day+' · '+x.count+' workshop'+(x.count===1?'':'s');
  msg.textContent='Your proposal goes directly to our team for review.';form.hidden=false;
  function review(){
   const a=form.elements.amount,parts=a.value.split('.');
   const total=Number(parts[0]+(parts[1]||'').padEnd(2,'0'))*(form.elements.kind.value==='rate'?x.count:1);
   button.disabled=!(a.validity.valid&&Number.isSafeInteger(total)&&total>0);
   form.querySelector('output').textContent=button.disabled?'Enter a positive amount with up to two decimals.':'Total · '+(total/100).toLocaleString('en-US',{style:'currency',currency:'USD'})
  }
  form.oninput=review;review()
 }).catch(()=>msg.textContent='This link is unavailable, expired or already used. Contact Playbook for help.');
 form.onsubmit=async e=>{
  e.preventDefault();if(button.disabled)return;button.disabled=true;
  try{await api('offer');form.reset();form.remove();history.replaceState(null,'',location.pathname);
   msg.textContent='Thank you. Your offer is with Playbook for review. No payment is due.'}
  catch{form.hidden=true;msg.textContent='We could not confirm the submission. Check with Playbook before trying again.'}
 };
 </script></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"private,no-store","Referrer-Policy":"no-referrer","Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`}})
}
