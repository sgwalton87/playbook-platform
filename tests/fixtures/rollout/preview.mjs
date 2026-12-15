import {workshops} from './workshops-ui.mjs';
import {cycle} from './cycle.mjs';
const demo=cycle(),route='BILL';
import {rehearsalQueue,blockers} from './partnerships.mjs';
import {agreement,gates,profile} from './cases.mjs';
import {books,handoff,closeReview} from './finance.mjs';
import {scope} from './reports.mjs';
import {delivery} from './delivery.mjs';
import {future} from './learner.mjs';
import {staffAnswer,sources} from './help.mjs';
const doc=document,main=doc.querySelector('main'),q=rehearsalQueue(),report=delivery();
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2}).format(c/100);
const btn=(id,text)=>'<button id="'+id+'">'+text+'</button>';
const row=(k,v)=>'<div class="row"><span>'+k+'</span><b>'+v+'</b></div>';
const options=['My queue','Agreement','Launch checks','Finance','Reports','Staff help'];
if(window.practiceLife===true)options.push('Life Lab');
let tab=window.openWorkshops?-2:-1,prepay=false,revoked=false,chart=true,selected=0,car=true,shock=false,rewind=false;
doc.querySelector('nav').innerHTML=options.map((title,i)=>btn('tab'+i,title)).join('');
const overview=doc.createElement('button');
overview.id='tab-1';overview.textContent='Overview';
doc.querySelector('nav').prepend(overview);
doc.querySelector('nav').insertAdjacentHTML('beforeend',btn('tab-2','Community workshops'));
function invoiceCard(inv,po){
 if(!inv)return '';
 const terms=inv.terms.replace(/^net(\d+)$/,'Net $1');
 return '<section class="invoice"><small>Fictional invoice · No delivery</small><h2>'+inv.ref+'</h2>'+
 row('From',inv.seller)+row('Bill to',inv.payer)+row('Signed agreement',inv.contractRef)+
 row('Purchase order',po?'Confirmed in rehearsal':'Withdrawn · Issue blocked')+row('Terms',terms)+
 row(inv.description,money(inv.gross))+row('Approved pilot credit',money(-inv.credit))+
 row('Invoice total',money(inv.amount))+row('Applied receipts',money(inv.paid))+
 row('Remaining balance',inv.providerId?money(inv.amount-inv.paid):'Unsent draft')+'</section>'
}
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
 const {rows:results,status}=report.read(!revoked);
 doc.getElementById('tab-2').setAttribute('aria-pressed',String(tab===-2));if(tab===-2)return workshops(main);
 if(tab===-1){
 h='<small>Campus partnership · '+agreement.quote.id+'</small><h1>'+agreement.quote.campus+'</h1><p>Practice a nonprofit agreement from first reply to month-end review. Reload to reset this fictional case.</p>'+
 '<section class="stats"><div>Agreement<b>'+money(agreement.quote.total)+'</b></div><div>Pilot credit<b>'+money(agreement.quote.credit)+'</b></div><div>After credit<b>'+money(agreement.quote.due)+'</b></div></section>'+
 '<p>'+completed+' of '+total+' steps complete</p><progress aria-label="Rehearsal steps" max="'+total+'" value="'+completed+'"></progress>'+action()+
 (inv?.state==='draft'?invoiceCard(inv,po):'')+(inv?.providerId?row('Outstanding',money(inv.amount-inv.paid))+row('Net deposits',money(inv.net)):'')+
 '<aside class="hold"><strong>Live BILL activity on hold</strong><br>Bank details are unverified. Confirm the environment, nonprofit bank ownership, receivables access and fees with BILL. This rehearsal cannot connect or send money.</aside>'+trail(history)
 }else if(tab===0){
 const list=[...q.rows.values()].filter(x=>x.owner);
 const current=list[selected];
 h='<h1>California outreach</h1><p>Bay territory · '+list.length+' assigned · '+[...q.rows.values()].filter(item=>item.stop).length+' suppressed · '+q.issues.size+' to verify</p><label>Review district <select id="district">'+list.map((x,i)=>'<option value="'+i+'" '+(selected===i?'selected':'')+'>'+x.name+'</option>').join('')+'</select></label>'+
 row('Owner',current.owner)+row('Backup',current.backup)+row('Source checked',current.sourceDate)+row('Stage',current.stop?'Do not contact':current.stage)+row('Next action',current.next||'Follow-up stopped')+row('Due',current.due||'None')+
 (current.stop?'':btn('stop','Simulate opt-out'))+'<h2>Draft for review</h2><p>'+(current.stop?'Suppressed. No message may be sent.':'Could we schedule a short conversation about your college access priorities and how your team measures student participation?')+'</p><button disabled>Sending disabled</button>'
 }else if(tab===1){
 h='<h1>'+agreement.quote.campus+'</h1><p>Annual campus agreement · '+agreement.quote.id+' · Revision '+agreement.quote.rev+'</p>'+row('Legal seller',agreement.quote.seller)+row('Payer',agreement.quote.campus)+row('Scope',agreement.quote.scope)+row('Annual price',money(agreement.quote.total))+row('Verified pilot credit',money(agreement.quote.credit))+row('Amount due',money(agreement.quote.due))+row('Campus signature',signed?'Officer A · simulated':'Pending')+row('Seller signature',signed?'Officer B · simulated':'Pending')+(!signed?action():'')+'<button disabled>Signature requests disabled</button>'
 }else if(tab===2){
 h='<h1>Launch on hold</h1><p>Compare payment terms on a fictional agreement. A signed contract alone cannot open access.</p>'+(!po?action():!inv?.providerId?btn('do-withdraw','Withdraw purchase order'):'')+btn('terms',prepay?'Compare signed terms':'Compare prepayment')+
 row('Terms',prepay?'Prepayment':agreement.quote.term.replace(/^net(\d+)$/,'Net $1'))+statuses.map(key=>row(...({signatures:['Contracts','Verify signatures'],issuedPO:['Procurement','Verify issued PO'],partnerAdmin:['Program owner','Verify campus administrator'],deposit:['Finance','Confirm net deposit']})[key])).join('')
 }else if(tab===3){
 h='<h1>Invoice rehearsal</h1><p><strong>Playbook Series Inc.</strong> · Nonprofit only</p><p>Full access reported. This rehearsal uses simulated BILL data. The credential is on hold pending a narrower scope.</p>'+btn('checkAccount','Test a mismatched account')+'<p id="accountResult" role="status"></p><p>Fictional matched-entity example. No provider connection or funds movement.</p>'+row('Provider route',route)+row('Reference',inv?.ref||'Awaiting draft')+row('Status',inv?.state||'Not issued')+
 row('Outstanding',inv?.providerId?money(inv.amount-inv.paid):'Not issued')+row('Net deposit',money(inv?.net||0))+row('Fees',money(inv?.fees||0))+
 invoiceCard(inv,po)+(inv?.state==='draft'?'<p>'+handoff(inv).steps.join(' → ')+'</p>':'')+action()+
 journal.map(j=>row(j.receipt,'Bank '+money(j.bank)+' · Fee '+money(j.fee)+' · A/R '+money(j.receivable))).join('')+(inv?.providerId?'<h2>Month-end review</h2>'+closeReview(inv,journal,null).issues.map(issue=>row('Open',issue)).join('')+'<p>A second reviewer must match each receipt, fee and net deposit to the statement.</p>':'')+trail(history)
 }else if(tab===4){
 h='<small>Internal draft · Fictional records</small><h1>Pilot outcomes</h1><p>'+scope.award+' · Revision '+report.revision+' · Cutoff '+scope.cutoff+'</p>'+btn('revoke',revoked?'Restore test access':'Simulate revoked access');
 if(!revoked){
  h+='<section class="task"><strong>Test a correction</strong><p>One starter’s completion can be corrected. Each change pauses reporting until the new revision is reviewed.</p>'+
    btn('missing','Remove evidence')+btn('correct','Confirm completion')+btn('restore','Restore original record')+'</section>';
 }
 if(results){
  h+=btn('chart',chart?'Show table':'Show chart')+results.map(([, , ,k,n,den,pct])=>
   row(k,n+(den===null?'':den===0?' · Rate unavailable':' / '+den+' · '+Number(pct.toFixed(2))+'%'))+
   (chart?'<meter aria-label="'+k+'" min="0" max="'+results[0][4]+'" value="'+n+'"></meter>':'')).join('')+
   '<p>Bars show shares of enrollment. Rates use starters. Activity does not establish learning gains.</p>';
 }else h+='<p class="hold">'+status+'. No report available.</p>'+(!revoked&&status==='Independent review required'?btn('approve','Simulate independent review'):'');
 }else if(tab===5){
 const allowed=sources.map(source=>source.type==='view'?{...source,safeFact:results?results[2][4]+' completed':null}:source);
 h='<h1>Staff source check</h1><p>What is the project, cutoff and number completed?</p>'+staffAnswer({active:true,drive:true,id:'staff',role:'operations',tenant:scope.tenant},allowed).map(a=>row(a.fact,a.citation||'Approved original')).join('')+
 (!results?'<p class="hold">Completion count unavailable.</p>':'')+'<p>Fictional staff sources only. No staff search is available to learners.</p>'
 }else{
 const r=future({car,rentShock:shock,rewind});
 h='<h1>Future Me</h1><p>Fictional dollars. Total modeled education cost less grants. Net cost is separate from borrowing.</p>'+r.routes.map(({name,cost,grant})=>row(name,money(cost)+' − '+money(grant)+' = '+money(cost-grant))).join('')+
 '<h2>Try a monthly budget</h2><p>Choose a separate commute and debt example. Either can go with either route.</p>'+btn('car',car?'Try transit bundle':'Try car bundle')+btn('rent',shock?'Undo rent increase':'Add '+money(r.shockAmount)+' rent')+(car?btn('rewind',rewind?'Undo rewind':'Rewind transportation only'):'')+
 row('Take-home',money(r.income))+row('Rent',money(r.rent))+row('Living and essentials',money(r.essentials))+row('Travel',money(r.travel))+row('Other debt',money(r.debt))+row('Remaining',money(r.remaining))+'<p>'+(r.remaining<0?'It’s okay to try again. Change one expense and see what happens.':'What would you keep for an emergency?')+'</p>'
 }
 main.innerHTML=h
}
doc.addEventListener('change',e=>{if(e.target.id==='district'){selected=Number(e.target.value);render()}});
doc.addEventListener('click',e=>{
 const id=e.target.id;
 if(!id.startsWith('tab')&&tab===-2)return;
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
 if(!revoked){
  if(id==='missing')report.revise(null);
  if(id==='correct')report.revise(true);
  if(id==='restore')report.revise(false);
  if(id==='approve')report.approve();
 }
 if(id==='chart')chart=!chart;
 if(id==='car'){car=!car;rewind=false}
 if(id==='rent')shock=!shock;
 if(id==='rewind')rewind=!rewind;
 render();doc.getElementById(id)?.focus()
});
render()
