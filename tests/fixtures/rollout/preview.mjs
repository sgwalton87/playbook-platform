import {rehearsalQueue,blockers} from './partnerships.mjs';
import {agreement,gates,profile,viewer,review,event} from './cases.mjs';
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
let tab=0,po=false,route='BILL',step=0,prepay=false,revoked=false,chart=true,selected=0,car=true,shock=false,rewind=false;
doc.querySelector('nav').innerHTML=options.map((title,i)=>btn('tab'+i,title)).join('');
const ledger=books();
let inv;
function render(){
 options.forEach((_,i)=>doc.getElementById('tab'+i).setAttribute('aria-pressed',String(i===tab)));
 const statuses=blockers(agreement,{...gates,issuedPO:po,partnerAdmin:false,deposit:inv?.state==='deposit reconciled'});
 if(prepay&&inv?.state!=='deposit reconciled')statuses.push('deposit');
 let h='';
 if(tab===0){
 const list=[...q.rows.values()].filter(x=>x.owner);
 const current=list[selected];
 h='<h1>California outreach</h1><p>Bay territory · 20 assigned districts · 1 suppressed at import · 1 needs verification</p><label>Review district <select id="district">'+list.map((x,i)=>'<option value="'+i+'" '+(selected===i?'selected':'')+'>'+x.name+'</option>').join('')+'</select></label>'+
 row('Owner',current.owner)+row('Backup',current.backup)+row('Source checked',current.sourceDate)+row('Stage',current.stop?'Do not contact':current.stage)+row('Next action',current.next||'Follow-up stopped')+row('Due',current.due||'None')+
 (current.stop?'':btn('stop','Simulate opt-out'))+'<h2>Draft for review</h2><p>'+(current.stop?'Suppressed. No message may be sent.':'Could we schedule a short conversation about your college access priorities and how your team measures student participation?')+'</p><button disabled>Sending disabled</button>'
 }else if(tab===1){
 h='<h1>Cypress Bay University</h1><p>Annual campus agreement · CY-01 · Revision 1</p>'+row('Legal seller',agreement.quote.seller)+row('Payer',agreement.quote.campus)+row('Scope',agreement.quote.scope)+row('Annual price',money(agreement.quote.total))+row('Verified pilot credit',money(agreement.quote.credit))+row('Amount due',money(agreement.quote.due))+row('Campus signature','Officer A · simulated')+row('Seller signature','Officer B · simulated')+'<button disabled>Signature requests disabled</button>'
 }else if(tab===2){
 h='<h1>Launch on hold</h1><p>Compare payment terms on a fictional agreement. A signed contract alone cannot open access.</p>'+btn('po',po?'Remove issued PO':'Simulate issued PO')+btn('terms',prepay?'Compare net 30':'Compare prepayment')+
 row('Terms',prepay?'Prepayment':'Net 30')+statuses.map(key=>row(...({issuedPO:['Procurement','Verify issued PO'],partnerAdmin:['Program owner','Verify campus administrator'],deposit:['Finance','Confirm net deposit']})[key])).join('')
 }else if(tab===3){
 h='<h1>Invoice rehearsal</h1><p><strong>Playbook Series Inc.</strong> · Nonprofit only</p><p>BILL approval reported. Live invoicing, API access and settlement ownership still need verification. Lili is a manual example only.</p>'+btn('checkAccount','Test a mismatched account')+'<p id="accountResult" role="status"></p><p>Fictional matched-entity example. No provider connection or funds movement.</p>'+row('Provider route',route)+row('Reference','CY-01-annual')+row('Status',inv?.state||'Not issued')+
 row('Balance',money(agreement.quote.due-(inv?.paid||0)))+row('Net deposit',money(inv?.net||0))+row('Fees',money(inv?.fees||0))+
 (!po?'<p>Open Launch checks and simulate an issued PO first.</p>':step===0?btn('route',route==='BILL'?'Try Lili instead':'Try BILL instead')+btn('draft','Prepare test draft'):
 step===1?'<p>'+handoff(inv).steps.join(' → ')+'</p>'+btn('post','Simulate Finance review and issue'):
 step<5?btn('post',['','','Post $5,000 less $10 fee','Post remaining $10,000','Reverse $2,000'][step]):'<p>Review reopened balance with Finance.</p>')+
 ledger.journal.map(j=>row(j.receipt,'Bank '+money(j.bank)+' · Fee '+money(j.fee)+' · A/R '+money(j.receivable))).join('')+(inv?.providerId?'<h2>Month-end review</h2>'+closeReview(inv,ledger.journal,null).issues.map(issue=>row('Open',issue)).join('')+'<p>A second reviewer must match each receipt, fee and net deposit to the statement.</p>':'')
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
 if(id==='po')po=!po;
 if(id==='terms')prepay=!prepay;
 if(id==='route'&&!inv)route=route==='BILL'?'Lili':'BILL';
 if(id==='draft'&&po&&!inv){inv=ledger.draft(agreement,{...profile,routes:[route]},route);step++}
 if(id==='post'&&po){
 if(step===1)ledger.issue(inv,'SIM-'+route,JSON.stringify(inv));
 else ledger.reconcile(inv,event(inv,step-1,[0,0,500000,1000000,-200000][step],step===2?1000:0));
 step++
 }
 if(id==='revoke')revoked=!revoked;
 if(id==='chart')chart=!chart;
 if(id==='car'){car=!car;rewind=false}
 if(id==='rent')shock=!shock;
 if(id==='rewind')rewind=!rewind;
 render();doc.getElementById(id)?.focus()
});
render()
