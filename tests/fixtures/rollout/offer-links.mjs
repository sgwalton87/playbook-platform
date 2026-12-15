import {randomBytes,createHash} from 'node:crypto';
import {createCatalog} from '../../../lib/email/template-database.mjs';
import {renderTemplate} from '../../../lib/email/render-template.mjs';
import {price} from './pricing.mjs';

const digest=v=>createHash('sha256').update(v).digest('hex');
export function linkStore(now=Date.now){
 const db=createCatalog(':memory:');
 db.exec(`CREATE TABLE offers(
 id TEXT PRIMARY KEY,token_hash TEXT UNIQUE,org TEXT,title TEXT,day TEXT,quantity INTEGER,
 expires INTEGER,state TEXT,kind TEXT,unit INTEGER,total INTEGER,submitted INTEGER,decided INTEGER
 ) STRICT;
 CREATE TABLE test_mail(offer TEXT,category TEXT,content TEXT,PRIMARY KEY(offer,category)) STRICT;`);
 const get=id=>db.prepare('SELECT * FROM offers WHERE id=?').get(id);
 const mail=(id,type,message)=>db.prepare('INSERT INTO test_mail VALUES(?,?,?)').run(id,type,JSON.stringify(message));
 function transaction(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
 }
 function staff(input,base){
  const {id,action,org,title,date,count}=input;
  if(!/^WS-[1-9]\d*$/.test(id))throw Error();
  if(action==='invite')return transaction(()=>{
   if(!(typeof org==='string'&&org.trim()&&typeof title==='string'&&title.trim()&&/^\d{4}-\d\d-\d\d$/.test(date)&&Number.isSafeInteger(count)&&count>0))throw Error();
   const key=randomBytes(24).toString('hex'),offerLink=base+'/offer#'+key;
   db.prepare("INSERT INTO offers VALUES(?,?,?,?,?,?,?,'Invited',NULL,NULL,NULL,NULL,NULL)").run(id,digest(key),org,title,date,count,now()+7*86400000);
   mail(id,'invitation',renderTemplate('workshop.invited',{org,title,date,count,offerLink}));
   return {offerLink}
  });
  const r=get(id);
  if(!r)throw Error();
  if(action==='read')return {state:r.state,unit:r.unit,kind:r.kind};
  if(action==='complete'&&r.state==='Approved'){
   mail(id,'thanks',renderTemplate('workshop.completed',{org:r.org,title:r.title,date:r.day,count:r.quantity}));
   return {completed:true}
  }
  if(!['Approved','Declined'].includes(action))throw Error();
  return transaction(()=>{
   if(db.prepare("UPDATE offers SET state=?,decided=? WHERE id=? AND state='Pending'").run(action,now(),id).changes!==1)throw Error();
   const message=renderTemplate('workshop.'+action.toLowerCase(),{org:r.org,title:r.title,date:r.day,count:r.quantity});
   mail(id,'decision',message);
   return {state:action,message}
  })
 }
 function guest(key,input){
  const hash=digest(key);
  const r=db.prepare("SELECT * FROM offers WHERE token_hash=? AND state='Invited' AND expires>?").get(hash,now());
  if(!r)throw Error();
  if(input.action==='read')return {org:r.org,title:r.title,date:r.day,count:r.quantity};
  if(input.action!=='submit'||typeof input.amount!=='string')throw Error();
  const p=price(input.kind,input.amount,r.quantity);
  return transaction(()=>{
  if(db.prepare("UPDATE offers SET state='Pending',token_hash=NULL,kind=?,unit=?,total=?,submitted=? WHERE token_hash=? AND state='Invited' AND expires>?").run(p.kind,p.unit,p.total,now(),hash,now()).changes!==1)throw Error();
  mail(r.id,'receipt',renderTemplate('workshop.received',{org:r.org,title:r.title,date:r.day,count:r.quantity}));
  return {submitted:true}
  })
 }
 return {staff,guest,letters:()=>db.prepare("SELECT category,content FROM test_mail").all(),mailCount:()=>db.prepare('SELECT count(*) AS n FROM test_mail').get().n,close:()=>db.close()}
}

export const offerPage=`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Playbook | Workshop offer</title>
<style>body{margin:0;background:#eef3f6;font:17px/1.55 system-ui;color:#102a45}main{max-width:500px;margin:5vh auto;border-radius:20px;background:white;padding:24px;border-top:6px solid #ed933a;overflow-wrap:anywhere}small{font-weight:bold;color:#914208}input,button,select{display:block;box-sizing:border-box;width:100%;border:1px solid #a6b5c0;border-radius:12px;font:inherit;padding:12px;margin:8px 0 20px}button{background:#086554;color:white;font-weight:bold}output{font-weight:bold;color:#086554}</style>
<main><small>PLAYBOOK SERIES INC. / PRACTICE</small><h1>Make a workshop offer</h1><p id="details"></p>
<form hidden autocomplete="off"><label>Offer type<select name="kind"><option value="rate">Fee per workshop</option><option value="honorarium">One total honorarium</option></select></label><label>Amount in USD<input inputmode="decimal" name="amount" required pattern="[0-9]+([.][0-9]{1,2})?"></label><output></output><p>Submit once. You’ll receive one decision. There’s no payment due now. Use fictional amounts only.</p><button>Submit offer</button></form><p role="status"></p></main>
<script>
const form=document.querySelector('form'),note=document.querySelector('[role=status]'),token=location.hash.slice(1);
window.addEventListener("hashchange",()=>location.reload());
async function request(data){
 const res=await fetch('/offer',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});
 if(!res.ok)throw Error();return res.json()
}
function close(message){form.reset();form.remove();note.textContent=message;history.replaceState(null,'','/offer')}
request({action:'read'}).then(r=>{
 document.querySelector('#details').textContent=r.org+' · '+r.title+' · '+r.date+' · '+r.count+' workshop'+(r.count===1?'':'s');
 form.hidden=false;
 form.oninput=()=>{
 const val=form.amount.value,unit=Math.round(Number(val)*100),total=unit*(form.kind.value==='rate'?r.count:1);
 const ok=form.amount.validity.valid&&Number.isSafeInteger(total)&&total>0;
 form.querySelector('output').textContent=ok?'Total '+(total/100).toLocaleString('en-US',{style:'currency',currency:'USD'}):'Use a positive amount with up to two decimals.';
 form.querySelector('button').disabled=!ok;
 };
 form.onsubmit=async e=>{
 e.preventDefault();form.querySelector('button').disabled=true;
 try{await request({action:'submit',amount:form.amount.value,kind:form.kind.value});close('Thank you. Your offer is with Playbook for review. No further action is needed.')}
 catch{close('We could not confirm submission. Please check with your facilitator.')}
 }
}).catch(()=>close('This link is unavailable, expired or already used.'));
</script></html>`;
