import {cycle} from './cycle.mjs';
const demo=cycle(),route='BILL';
import {rehearsalQueue,blockers} from './partnerships.mjs';
import {agreement,gates,profile,viewer,review} from './cases.mjs';
import {books,handoff,closeReview} from './finance.mjs';
import {fixture,snapshot,exportRows} from './reports.mjs';
import {future} from './learner.mjs';
import {staffAnswer,sources} from './help.mjs';
const doc=document,main=doc.querySelector('main'),q=rehearsalQueue(),s=snapshot(fixture());
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(c/100);
const btn=(id,text)=>'<button id="'+id+'">'+text+'</button>';
const row=(k,v)=>'<div class="row"><span>'+k+'</span><b>'+v+'</b></div>';
const options=['My queue','Agreement','Launch checks','Finance','Reports','Staff help'];
if(window.practiceLife===true)options.push('Life Lab');
let tab=-1,prepay=false,revoked=false,chart=true,selected=0,car=true,shock=false,rewind=false;
doc.querySelector('nav').innerHTML=options.map((title,i)=>btn('tab'+i,title)).join('');
const overview=doc.createElement('button');
overview.id='tab-1';overview.textContent='Overview';
doc.querySelector('nav').prepend(overview);
function trail(history){
 return '<h2>Review trail</h2>'+(history.length?history.slice().reverse().map(x=>row(x.sequence+' · '+x.owner,x.action+(x.balance===null?'':' · '+money(x.balance)+' due'))).join(''):'<p>Your first simulated action will appear here.</p>')
}
function action(){
 const t=demo.next();
 return t?'<section class="task"><small>Next · '+t.owner+'</small><br>'+btn('do-'+t.id,t.label)+
 (t.id==='reply'?btn('do-stop','Simulate opt-out'):'')+'</section>':
 '<p class="hold">'+(demo.read().stopped?'Campus opted out. Follow-up stopped.':'Controller review required. Reconcile the reversal before closing the month.')+'</p>'
}
function render(){
 const {po,invoice:inv,journal,history,signed,completed,total}=demo.read();
 overview.setAttribute('aria-pressed',String(tab===-1));
 options.forEach((_,i)=>doc.getElementById('tab'+i).setAttribute('aria-pressed',String(i===tab)));
 const statuses=blockers(signed?agreement:null,{...gates,issuedPO:po,partnerAdmin:false,deposit:inv?.state==='deposit reconciled'});
 if(prepay&&inv?.state!=='deposit reconciled')statuses.push('deposit');
 let h='';
 if(tab===-1){
 h='<small>Campus partnership · CY-01</small><h1>Cypress Bay University</h1><p>Practice a nonprofit agreement from first reply to month-end review. Reload to reset this fictional case.</p>'+
 '<section class="stats"><div>Agreement<b>'+money(agreement.quote.total)+'</b></div><div>Pilot credit<b>'+money(agreement.quote.credit)+'</b></div><div>After credit<b>'+money(agreement.quote.due)+'</b></div></section>'+
 '<p>'+completed+' of '+total+' steps complete</p><progress aria-label="Rehearsal steps" max="'+total+'" value="'+completed+'"></progress>'+action()+
 (inv?.providerId?row('Outstanding',money(inv.amount-inv.paid))+row('Net deposits',money(inv.net)):'')+
 '<aside class="hold"><strong>Live BILL activity on hold</strong><br>Bank details are unverified. Confirm the environment, nonprofit bank ownership, receivables access and fees with BILL. This rehearsal cannot connect or send money.</aside>'+trail(history)
 }else if(tab===0){
 const list=[...q.rows.values()].filter(x=>x.owner);
 const current=list[selected];
 h='<h1>California outreach</h1><p>Bay territory · 20 assigned districts · 1 suppressed at import · 1 needs verification</p><label>Review district <select id="district">'+list.map((x,i)=>'<option value="'+i+'" '+(selected===i?'selected':'')+'>'+x.name+'</option>').join('')+'</select></label>'+
 row('Owner',current.owner)+row('Backup',current.backup)+row('Source checked',current.sourceDate)+row('Stage',current.stop?'Do not contact':current.stage)+row('Next action',current.next||'Follow-up stopped')+row('Due',current.due||'None')+
 (current.stop?'':btn('stop','Simulate opt-out'))+'<h2>Draft for review</h2><p>'+(current.stop?'Suppressed. No message may be sent.':'Could we schedule a short conversation about your college access priorities and how your team measures student participation?')+'</p><button disabled>Sending disabled</button>'
 }else if(tab===1){
 h='<h1>Cypress Bay University</h1><p>Annual campus agreement · CY-01 · Revision 1</p>'+row('Legal seller',agreement.quote.seller)+row('Payer',agreement.quote.campus)+row('Scope',agreement.quote.scope)+row('Annual price',money(agreement.quote.total))+row('Verified pilot credit',money(agreement.quote.credit))+row('Amount due',money(agreement.quote.due))+row('Campus signature',signed?'Officer A · simulated':'Pending')+row('Seller signature',signed?'Officer B · simulated':'Pending')+(!signed?action():'')+'<button disabled>Signature requests disabled</button>'
 }else if(tab===2){
 h='<h1>Launch on hold</h1><p>Compare payment terms on a fictional agreement. A signed contract alone cannot open access.</p>'+(!po?action():!inv?.providerId?btn('do-withdraw','Withdraw purchase order'):'')+btn('terms',prepay?'Compare net 30':'Compare prepayment')+
 row('Terms',prepay?'Prepayment':'Net 30')+statuses.map(key=>row(...({signatures:['Contracts','Verify signatures'],issuedPO:['Procurement','Verify issued PO'],partnerAdmin:['Program owner','Verify campus administrator'],deposit:['Finance','Confirm net deposit']})[key])).join('')
 }else if(tab===3){
 h='<h1>Invoice rehearsal</h1><p><strong>Playbook Series Inc.</strong> · Nonprofit only</p><p>BILL approval reported. Live invoicing, API access and settlement ownership still need verification.</p>'+btn('checkAccount','Test a mismatched account')+'<p id="accountResult" role="status"></p><p>Fictional matched-entity example. No provider connection or funds movement.</p>'+row('Provider route',route)+row('Reference','CY-01-annual')+row('Status',inv?.state||'Not issued')+
 row('Outstanding',inv?.providerId?money(inv.amount-inv.paid):'Not issued')+row('Net deposit',money(inv?.net||0))+row('Fees',money(inv?.fees||0))+
 (inv?.state==='draft'?'<p>'+handoff(inv).steps.join(' → ')+'</p>':'')+action()+
 journal.map(j=>row(j.receipt,'Bank '+money(j.bank)+' · Fee '+money(j.fee)+' · A/R '+money(j.receivable))).join('')+(inv?.providerId?'<h2>Month-end review</h2>'+closeReview(inv,journal,null).issues.map(issue=>row('Open',issue)).join('')+'<p>A second reviewer must match each receipt, fee and net deposit to the statement.</p>':'')+trail(history)
 }else if(tab===4){
 h='<h1>December outcomes</h1><p>DEMO-01 · Revision 1 · January 3 cutoff · Internal draft</p>'+btn('revoke',revoked?'Restore test access':'Simulate revoked access');
 try{
 const results=exportRows(s,{...viewer,active:!revoked},review(s));
 h+=btn('chart',chart?'Show table':'Show chart')+results.map(([, , ,k,n,den,pct])=>row(k,n+(den?' / '+den+' · '+pct+'%':''))+(chart?'<meter aria-label="'+k+'" min="0" max="20" value="'+n+'"></meter>':'')).join('')+'<p>Rates use the 16 starters. Activity counts do not establish learning gains.</p>'
 }catch{h+='<p>Access denied. No report available.</p>'}
 }else if(tab===5){
 h='<h1>Staff source check</h1><p>What is the project, cutoff and number completed?</p>'+staffAnswer({active:true,drive:true,id:'staff',role:'operations',tenant:'Cypress'},sources).map(a=>row(a.fact,a.citation||'Approved original')).join('')+'<p>Three fictional sources. No staff search is available to learners.</p>'
 }else{
 const r=future({car,rentShock:shock,rewind});
 h='<h1>Future Me</h1><p>Fictional 2026 dollars. Total modeled education cost less grants. Net cost is separate from borrowing.</p>'+row('Route A','$24,000 − $10,000 = $14,000')+row('Route B','$14,000 − $6,000 = $8,000')+
 '<h2>Try a monthly budget</h2><p>Choose a separate commute and debt example. Either can go with either route.</p>'+btn('car',car?'Try transit bundle':'Try car bundle')+btn('rent',shock?'Undo rent increase':'Add $500 rent')+(car?btn('rewind',rewind?'Undo rewind':'Rewind transportation only'):'')+
 row('Take-home','$3,300')+row('Rent',money(r.rent))+row('Living and essentials','$850')+row('Travel',money(r.travel))+row('Other debt',money(r.debt))+row('Remaining',money(r.remaining))+'<p>'+(r.remaining<0?'It’s okay to try again. Change one expense and see what happens.':'What would you keep for an emergency?')+'</p>'
 }
 main.innerHTML=h
}
doc.addEventListener('change',e=>{if(e.target.id==='district'){selected=Number(e.target.value);render()}});
doc.addEventListener('click',e=>{
 const id=e.target.id;
 if(id==='checkAccount'){
  const result=doc.getElementById('accountResult');
  try{
   books().draft(agreement,{...profile,routes:[route],organizations:{[route]:'SIM-OTHER'}},route);
   result.textContent='Unexpected acceptance. Stop for review.';
  }catch(error){
   result.textContent=error.message==='Wrong provider organization'?'Blocked. This account does not belong to the nonprofit.':'Unexpected error. Stop for review.';
  }
  return
 }
 if(!id)return;
 if(id.startsWith('tab'))tab=Number(id.slice(3));
 if(id==='stop')q.touch([...q.rows.values()][selected].id,'Territory lead','opt out','2026-12-17');
 if(id.startsWith('do-'))demo.act(id.slice(3));
 if(id==='terms')prepay=!prepay;
 if(id==='revoke')revoked=!revoked;
 if(id==='chart')chart=!chart;
 if(id==='car'){car=!car;rewind=false}
 if(id==='rent')shock=!shock;
 if(id==='rewind')rewind=!rewind;
 render();doc.getElementById(id)?.focus()
});
render()
