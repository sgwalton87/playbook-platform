import {notes} from './notes.mjs';
import {library,showMail} from './letters.mjs';
import {workshops,stopPolling} from './workshops-ui.mjs';
import {cycle} from './cycle.mjs';
const demo=cycle(),route='BILL';
import {rehearsalQueue,blockers} from './partnerships.mjs';
import {agreement,gates,profile} from './cases.mjs';
import {books,handoff,closeReview} from './finance.mjs';
import {scope} from './reports.mjs';
import {delivery} from './delivery.mjs';
import {events,brief,leave,watchBrief} from './events.mjs';
import {life} from './life.mjs';
import {download,saveFile} from './pdf.mjs';
import {staffAnswer,sources} from './help.mjs';
const doc=document,main=doc.querySelector('main'),q=rehearsalQueue(),report=delivery();
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2}).format(c/100);
const btn=(id,text)=>'<button id="'+id+'">'+text+'</button>';
const row=(k,v)=>'<div class="row"><span>'+k+'</span><b>'+v+'</b></div>';
const options=['My queue','Agreement','Launch checks','Finance','Reports','Staff help'];
if(window.practiceLife===true)options.push('Life Lab');
let tab=location.pathname.endsWith("Workshops.html")?-2:location.pathname.endsWith("Life-Lab.html")&&window.practiceLife?6:location.pathname.endsWith("Emails.html")?-4:-1,prepay=false,revoked=false,chart=true,selected=0,admin=false;
doc.querySelector('nav').innerHTML=options.map((title,i)=>btn('tab'+i,title)).join('');
const overview=doc.createElement('button');
overview.id='tab-1';overview.textContent='Overview';
doc.querySelector('nav').prepend(overview);
doc.querySelector('nav').insertAdjacentHTML('beforeend',btn('tab-2','Community workshops')+btn('tab-3','Events')+btn('tab-4','Email library'));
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
 if(t&&['partial','settle','reverse'].includes(t.id)){
  const inv=demo.read().invoice,reverse=t.id==='reverse';
  return '<section class="task"><strong>Manual practice only · BILL disconnected</strong><p>Signed sample '+money(inv.gross)+' less pilot credit '+money(inv.credit)+' less receipts '+money(inv.paid)+' = '+money(inv.amount-inv.paid)+' due. A credit is not a payment.</p><label>'+(reverse?'Reversal':'Payment')+' in USD <input id="gross" inputmode="decimal"></label>'+(reverse?'':'<label> Processing fee in USD (optional) <input id="charge" inputmode="decimal"></label>')+'<br>'+btn('do-'+t.id,reverse?'Record practice reversal':'Record practice payment')+'<p id="payError" role="alert"></p></section>'
 }
 return t?'<section class="task"><small>Next · '+t.owner+'</small><br>'+btn('do-'+t.id,t.label)+
 (t.id==='reply'?btn('do-stop','Simulate opt-out'):'')+'</section>':
 '<p class="hold">'+(demo.read().stopped?'Campus opted out. Follow-up stopped.':'Controller review required. Reconcile the reversal before closing the month.')+'</p>'
}
let proof=null;
function render(){
 leave();stopPolling();
 doc.getElementById("tab-4").setAttribute("aria-pressed",String(tab===-4));
 doc.getElementById('tab-3').setAttribute('aria-pressed',String(tab===-3));

 const {po,invoice:inv,journal,history,signed,completed,total}=demo.read();
 overview.setAttribute('aria-pressed',String(tab===-1));
 options.forEach((_,i)=>doc.getElementById('tab'+i).setAttribute('aria-pressed',String(i===tab)));
 const statuses=blockers(signed?agreement:null,{...gates,issuedPO:po,partnerAdmin:admin,deposit:inv?.state==='deposit reconciled'});
 if(prepay&&inv?.state!=='deposit reconciled')statuses.push('deposit');
 let h='';
 const {rows:results,status}=report.read(!revoked);
 doc.getElementById('tab-2').setAttribute('aria-pressed',String(tab===-2));if(tab===-2)return workshops(main);
 if(tab===-4)return library(main);
 if(tab===-3&&!revoked)return events(main);
 if(tab===-3){main.textContent='Access denied';return}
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
 '<section class="invoice"><small>Fictional district · '+current.id+'</small><h2>'+current.name+'</h2>'+row('Program focus',current.focus)+row('Audience',current.audience)+row('Proposed workshop',current.workshop)+'</section>'+row('Owner',current.owner)+row('Backup',current.backup)+row('Source checked',current.sourceDate)+row('Stage',current.stop?'Do not contact':current.stage)+row('Next action',current.next||'Follow-up stopped')+row('Due',current.due||'None')+
 (current.stop?(q.canUndo(current.id)?btn('undoStop','Undo simulated opt-out'):''):btn('stop','Simulate opt-out'))+
 q.history.filter(x=>x.id===current.id).map(x=>row(x.outcome,x.at)).join('')+'<h2>Draft for review</h2><div id="districtMail">'+(current.stop?'Suppressed. No message may be sent.':'')+'</div><button disabled>Sending disabled</button>'
 }else if(tab===1){
 h='<h1>'+agreement.quote.campus+'</h1><p>Annual campus agreement · '+agreement.quote.id+' · Revision '+agreement.quote.rev+'</p>'+row('Legal seller',agreement.quote.seller)+row('Payer',agreement.quote.campus)+row('Scope',agreement.quote.scope)+row('Annual price',money(agreement.quote.total))+row('Verified pilot credit',money(agreement.quote.credit))+row('Amount due',money(agreement.quote.due))+row('Campus signature',signed?'Officer A · simulated':'Pending')+row('Seller signature',signed?'Officer B · simulated':'Pending')+(!signed?action():'')+'<button disabled>Signature requests disabled</button>'
 }else if(tab===2){
 h='<h1>'+(statuses.length?'Launch on hold':'Practice checks complete')+'</h1><p>These checks update when you change the simulated agreement, purchase order or payment. The supplier, privacy, security, accessibility, program and reporting checks are preset examples. No live systems are connected.</p>'+
 row('Agreement '+agreement.quote.id,signed?'Signed':'Awaiting signatures')+row('Purchase order',po?'Verified':'Missing')+row('Payment record',inv?.state||'No invoice')+row('Campus administrator',admin?'Confirmed in practice':'Awaiting confirmation')+btn('admin',admin?'Undo administrator check':'Simulate administrator confirmation')+(!po?action():!inv?.providerId?btn('do-withdraw','Withdraw purchase order'):'')+btn('terms',prepay?'Compare signed terms':'Compare prepayment')+
 row('Terms',prepay?'Prepayment':agreement.quote.term.replace(/^net(\d+)$/,'Net $1'))+statuses.map(key=>row(...({signatures:['Contracts','Verify signatures'],issuedPO:['Procurement','Verify issued PO'],partnerAdmin:['Program owner','Verify campus administrator'],deposit:['Finance','Confirm net deposit']})[key])).join('')
 }else if(tab===3){
 h='<h1>Invoice rehearsal</h1><p><strong>Playbook Series Inc.</strong> · Nonprofit only</p><p>Full access reported. This rehearsal uses simulated BILL data. The credential is on hold pending a narrower scope.</p>'+btn('checkAccount','Test a mismatched account')+'<p id="accountResult" role="status"></p><p>Fictional matched-entity example. No provider connection or funds movement.</p>'+row('Provider route',route)+row('Reference',inv?.ref||'Awaiting draft')+row('Status',inv?.state||'Not issued')+
 row('Outstanding',inv?.providerId?money(inv.amount-inv.paid):'Not issued')+row('Net deposit',money(inv?.net||0))+row('Fees',money(inv?.fees||0))+
 invoiceCard(inv,po)+(inv?.state==='draft'?'<p>'+handoff(inv).steps.join(' → ')+'</p>':'')+action()+
 journal.map(j=>row(j.receipt+' · Manual practice','Applied '+money(-j.receivable)+' · Bank '+money(j.bank)+' · Fee '+money(j.fee)+' · A/R '+money(j.receivable))).join('')+(inv?.providerId?'<h2>Month-end review</h2>'+closeReview(inv,journal,null).issues.map(issue=>row('Open',issue)).join('')+'<p>A second reviewer must match each receipt, fee and net deposit to the statement.</p>':'')+trail(history)
 }else if(tab===4){
 h='<small>Internal draft · Fictional records</small><h1>Pilot outcomes</h1><p>'+scope.award+' · Revision '+report.revision+' · Cutoff '+scope.cutoff+'</p>'+btn('revoke',revoked?'Restore test access':'Simulate revoked access');
 if(!revoked){
  h+='<section class="task"><strong>Test a correction</strong><p>One starter’s completion can be corrected. Each change pauses reporting until the new revision is reviewed.</p>'+
    btn('missing','Remove evidence')+btn('correct','Confirm completion')+btn('restore','Restore original record')+'</section>';
 }
 if(!revoked){
  h+='<section class="invoice"><h2>Supporting evidence</h2><p>Attach a fictional sign-in sheet or a redacted Zoom screenshot. Stored in this tab until reload. Changing evidence reopens review. Attendance alone never changes completion numbers.</p><input type="file" id="proof" aria-label="Attach practice evidence" style="max-width:100%" accept=".pdf,.png,.jpg,.jpeg"><p id="fileStatus"></p>'+(proof?btn('openProof','Download attached file')+btn('clearProof','Remove attachment'):'')+'</section>';
 }
 if(results){
  h+='<div class="task">'+(report.read(true).stamp.action==='Sample loaded'?'Previously reviewed example · Loaded ':'Reviewed by practice reviewer B · ')+new Date(report.read(true).stamp.at).toLocaleString()+'<br>Internal report ready. External release is disabled.</div>'+btn('reportPdf','Download report (PDF)')+btn('chart',chart?'Show table':'Show chart');
  const format=([,,,k,n,den,pct])=>[k,n+(den===null?'':den===0?' · Rate unavailable':' / '+den+' · '+Number(pct.toFixed(2))+'%')];
  h+=chart?results.map(r=>row(...format(r))+'<meter aria-label="'+r[3]+'" min="0" max="'+results[0][4]+'" value="'+r[4]+'"></meter>').join(''):
   '<table class="report"><caption>Pilot participation</caption><thead><tr><th>Stage</th><th>Count and rate</th></tr></thead><tbody>'+results.map(r=>'<tr><th scope="row">'+r[3]+'</th><td>'+format(r)[1]+'</td></tr>').join('')+'</tbody></table>';
  h+='<p>'+(chart?'Bars show shares of enrollment. ':'')+'Rates use starters. Activity does not establish learning gains.</p>';
 }else h+='<p class="hold">'+status+'. No report available.</p>'+(!revoked&&status==='Independent review required'?btn('approve','Simulate independent review'):'');
 if(!revoked)h+='<details><summary>Review history</summary>'+report.log().map(x=>row('Revision '+x.revision+' · '+x.action,x.reviewer+' · '+x.at)).join('')+'</details>';
 }else if(tab===5){
 const allowed=sources.map(source=>source.type==='view'?{...source,safeFact:results?results[2][4]+' completed':null}:source);
 h='<h1>Staff help</h1><p>Check the pilot brief before reporting results. The source check uses a fictional project file, the operations brief and reviewed totals from Reports. No inbox, Drive or student search is connected.</p><h2>What is the project, cutoff and number completed?</h2>'+staffAnswer({active:!revoked,drive:true,id:'staff',role:'operations',tenant:scope.tenant},allowed).map(a=>row(a.fact,a.citation||'Approved original')).join('')+
 (!results?'<p class="hold">Completion count unavailable.</p>':'')+'<p>Fictional staff sources only. No staff search is available to learners.</p>'+(revoked?'':'<div id="visits">'+brief()+'</div>')
 }else{
 return life(main)
 }
 main.innerHTML=h;
 if(tab===0){
  const district=[...q.rows.values()].filter(x=>x.owner)[selected];
  if(!district.stop)showMail(doc.getElementById('districtMail'),'district.intro',district);
  if(!revoked)notes(main,'district:'+district.id,district.name)
 }
 if(!revoked&&[-1,1,2,3].includes(tab))notes(main,'campus:'+agreement.quote.campus,agreement.quote.campus);
 if(tab===5&&!revoked)watchBrief(main);
 const input=doc.getElementById('proof');
 if(input){
  const msg=doc.getElementById('fileStatus');
  msg.textContent=proof?proof.name+' · '+proof.size+' bytes · attached to revision '+report.revision:'No file attached. The sample includes a fictional activity log.';
  input.onchange=async()=>{
   const file=input.files[0];
   if(!file)return;
   const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer());
   if(!input.isConnected||revoked)return;
   const signature={'application/pdf':[37,80,68,70,45],'image/png':[137,80,78,71,13,10,26,10],'image/jpeg':[255,216,255]}[file.type];
   if(!signature?.every((n,i)=>bytes[i]===n)||file.size>5*1024*1024){msg.textContent='Choose a PDF, PNG or JPEG up to 5 MB.';return}
   proof=file;report.attach();render()
  };
 }
}
doc.addEventListener('change',e=>{if(e.target.id==='district'){selected=Number(e.target.value);render()}});
doc.addEventListener('click',e=>{
 if(e.target.tagName!=='BUTTON')return;
 const id=e.target.id;
 if(!id.startsWith('tab')&&[-2,-3,-4,6].includes(tab))return;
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
 const district=[...q.rows.values()].filter(x=>x.owner)[selected];
 if(id==='stop')q.touch(district.id,district.owner,'opt out',new Date().toISOString());
 if(id==='undoStop')q.undo(district.id,district.owner,new Date().toISOString());
 if(id.startsWith('do-')){
  try{demo.act(id.slice(3),doc.querySelector('#gross')?.value,doc.querySelector('#charge')?.value)}
  catch(error){
   const msg=doc.querySelector('#payError');if(!msg)throw error;
   msg.textContent='Check the amount, fee and available balance. Nothing posted.';return
  }
 }
 if(id==='terms')prepay=!prepay;
 if(id==='revoke'){revoked=!revoked;if(revoked&&proof){proof=null;report.attach()}}
 if(!revoked){
  if(id==='missing')report.revise(null);
  if(id==='correct')report.revise(true);
  if(id==='restore')report.revise(false);
  if(id==='approve')report.approve();
 }
 if(!revoked&&proof&&id==='openProof'){
  const attached=proof;saveFile(e.target,attached,attached.name,()=>!revoked&&proof===attached);return
 }
 if(!revoked&&id==='clearProof'){proof=null;report.attach()}
 if(id==='chart')chart=!chart;
 if(id==='admin')admin=!admin;
 if(id==='reportPdf'){
  const {rows,stamp}=report.read(!revoked);
  if(rows)download(e.target,'Pilot outcomes',[
   {title:scope.tenant+'   /   '+scope.award+'   /   Revision '+report.revision,lines:['Cutoff   '+scope.cutoff,(stamp.action==='Sample loaded'?'Reviewed sample loaded':'Practice reviewer B approved')+'   /   '+stamp.at,proof?'Supplemental evidence attached to this revision':'Source   /   Practice activity log']},
   {title:'Participation',lines:rows.map(([, , ,k,n,d,pct])=>k+'   '+n+(d===null?'':d?' of '+d+' starters   /   '+pct.toFixed(2)+'%':'   /   Rate unavailable'))},
   {title:'How to read this report',lines:['Rates use starters. Participation alone does not establish a learning gain. No roster or contact details are included.']}
  ],'Internal sample   /   Fictional pilot   /   Reviewed',()=>report.read(!revoked).stamp===stamp);
  return
 }
 render();doc.getElementById(id)?.focus()
});
render()
