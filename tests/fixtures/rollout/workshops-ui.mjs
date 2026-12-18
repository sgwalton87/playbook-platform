import {offerBook,summary,usd,price} from './offers.mjs';

import {notes} from './notes.mjs';
const book=offerBook();
import {showMail,escape} from './letters.mjs';
const auth=location.hostname==='127.0.0.1'&&/^#host=[a-f0-9]{48}$/.test(location.hash)?location.hash.slice(6):null;
const links=new Map();
let active,previous,draft={},mode='compose',poll;
async function sync(data){
 const res=await fetch('/workshops',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(data)});
 if(!res.ok)throw Error('The practice server could not confirm this action. Check the current invitation.');
 return res.json()
}
export function stopPolling(){clearInterval(poll)}
const field=(name,label,type='text',attrs='required')=>
 '<label>'+label+'<input name="'+name+'" type="'+type+'" '+attrs+'></label>';
const action=(key,label)=>'<button type="submit" name="action" value="'+key+'">'+label+'</button>';
const days=times=>times.length?(times.reduce((a,b)=>a+b,0)/times.length/86400000).toFixed(1)+' days':'—';

const identifier=r=>escape(r.org)+' · '+escape(r.title)+' · '+r.date+' · '+r.count+(r.count===1?' workshop':' workshops');

export function workshops(main){
 stopPolling();
 const rows=book.list(), r=rows.find(item=>item.id===active);
 const host=r?.state==='Invited',sent=host&&mode==='inbox',received=mode==='thanks'&&r?.state==='Pending';
 let h='<small>Year one · '+(host?'Partner preview':'Playbook staff')+'</small>';
 if(received){
  h+='<h1>Thank you</h1><p>Your offer is with Playbook for review. You’ll receive one decision. No further action is needed.</p><div id="receivedMail"></div><button type="button" id="staffOffer">Return to staff review</button>';
 }else if(!r){
  h+='<h1>Community workshops</h1><p>Invite a host to suggest a fee per workshop or one honorarium for the series. Review their offer once.</p>'+
   field('org','Host organization')+field('title','Workshop title')+
   field('date','First workshop date','date')+field('count','Number of workshops','number','required min="1" step="1" value="1"')+
   field('target','Internal goal for the full booking in USD (optional)','text','inputmode="decimal"')+
   '<button type="button" id="previewInvite">Preview invitation</button><button type="button" id="example">Use a fictional example</button><button type="button" id="undoExample" hidden>Undo example</button><p role="status" id="changed"></p>'+
   '<p>Preview shows the email without saving. The example fills the fields above. Undo restores your entries.</p>'+
   '<section id="previewBox" hidden><h2 tabindex="-1">Invitation preview · unsent</h2><div id="letter"></div><button type="button" id="editInvite">Back to editing</button>'+
   '<p>Recipient · Host test inbox. This rehearsal never sends external email.</p>'+action('invite','Send to test inbox')+'</section>';
 }else if(sent){
  h+='<h1>Host test inbox</h1><p>Invitation sent here only. '+(auth?'Open the button in another browser to try the private link. Staff review will open here when the offer arrives.':'Use the link below to play the host in this tab.')+'</p><div id="hostMail"></div>';
 }else if(host){
  const p=book.partner(active);
  h+='<h1>What can your organization offer?</h1><p>'+identifier(p)+'</p>'+
   '<label>Offer type<select name="kind"><option value="rate">Fee per workshop</option><option value="honorarium">One honorarium for all workshops</option></select></label>'+
   field('amount','Your offer in USD','text','required inputmode="decimal"')+
   '<p><output>Enter an amount to see the full total.</output></p><p>Submit once. Playbook will accept or decline. A signed agreement confirms the booking.</p>'+action('propose','Submit practice offer');
 }else{
  h+='<h1>'+r.state+'</h1><p>'+identifier(r)+'</p><section class="task"><b>'+usd(r.total)+'</b> · '+
   (r.kind==='rate'?usd(r.unit)+' per workshop':'Total honorarium')+
   (r.target?'<p>Private goal '+usd(r.target)+' · Difference '+usd(r.total-r.target)+'</p>':'')+'</section>';
  if(r.state==='Pending')h+=action('Approved','Approve')+action('Declined','Decline');
  if(r.receipt)h+='<details><summary>Host test inbox · Offer received</summary><div id="receivedMail"></div></details>';
  if(r.ref&&!r.delivered)h+=action('complete','Confirm workshop completed');
  if(r.thanks)h+='<h2>Host test inbox · Thank-you sent</h2><div id="thanksMail"></div>';
  if(r.reply)h+='<h2>Host test inbox · Decision sent</h2><div id="decisionMail"></div>';
  if(r.state==='Approved')h+=action('draft','Simulate signed terms and PO · Draft invoice');
  if(r.ref)h+='<p>'+r.ref+' · Paid '+usd(r.paid)+' · Balance '+usd(r.total-r.paid)+'</p>';
  if(r.state==='Draft')h+=action('issue','Simulate issuing invoice');
  if(r.state==='Issued')h+=field('amount','Manual practice payment in USD · BILL disconnected','text','required inputmode="decimal"')+action('receive','Record practice payment');
  h+='<h2>Timeline</h2>'+[['Invited',r.invited],['Offered',r.submitted],[r.decision,r.decided],['Drafted',r.drafted],['Issued',r.issued],
    ...(r.receipts??[]).map(x=>['Received '+usd(x.gross),x.at])].filter(x=>x[1]).map(([label,at])=>'<p>'+label+' · '+new Date(at).toLocaleString()+'</p>').join('');
 }
 const history=host||received||!rows.length?'':'<h2>Partner history</h2>'+summary(rows).map(g=>
  '<article class="invoice"><h3>'+escape(g.org)+'</h3><p>'+g.invitations+' invited · '+g.offers+' offers · '+g.approved+' approved · '+g.declined+' declined</p><p>Proposed '+usd(g.proposed)+' · Accepted '+usd(g.accepted)+' · Received '+usd(g.received)+' across '+g.payments+' payments</p><p>Average time to offer '+days(g.waits)+' · Invoice to full payment '+days(g.collection)+'</p></article>').join('')+
 rows.map(item=>'<button type="button" data-record="'+item.id+'">'+identifier(item)+' · '+item.state+'</button>').join('');
 main.innerHTML='<div class="work"><form novalidate>'+h+'<p role="alert"></p></form>'+
 (r&&!received?'<button type="button" data-record="">'+(host?'Exit partner preview':'New invitation')+'</button>':'')+
 history+'<p>Practice only. Use fictional data. Reloading clears the session. Emails and invoices stay here.</p></div>';
 if(r&&!host&&!received)notes(main,'host:'+r.key,r.org);
 const form=main.querySelector('form');
 const setFields=values=>{for(const [key,v] of Object.entries(values))form.elements.namedItem(key).value=v};
 if(!r){
  setFields(draft);
  const box=form.querySelector('#previewBox'),changed=form.querySelector('#changed'),undo=form.querySelector('#undoExample');
  const preview=()=>{
   draft=Object.fromEntries(new FormData(form));
   showMail(form.querySelector('#letter'),'workshop.invited',draft);
   form.querySelector('#letter a').onclick=e=>{e.preventDefault();changed.textContent='Send to the test inbox to activate the private form.';form.querySelector('[value=invite]').focus()};
   undo.hidden=!previous
  };
  form.oninput=()=>{changed.textContent='Draft updated.';preview()};
  form.querySelector('#example').onclick=()=>{
   previous??={...draft};
   setFields({org:'Cypress Family Center',title:'Family Money Night',date:'2027-05-15',count:'2',target:''});
   changed.textContent='Sample loaded. Your previous entries are saved for Undo.';preview()
  };
  undo.onclick=()=>{setFields(previous);previous=null;changed.textContent='Your previous entries are restored.';preview()};
  form.querySelector('#previewInvite').onclick=()=>{
   preview();box.hidden=false;box.querySelector('h2').focus();box.scrollIntoView({block:'start'})
  };
  form.querySelector('#editInvite').onclick=()=>{box.hidden=true;form.elements.namedItem('org').focus()};
  preview()
 }
 if(sent){
  const node=form.querySelector('#hostMail');
  showMail(node,'workshop.invited',{...book.partner(active),offerLink:links.get(active)});
  if(auth){
   const id=active;
   poll=setInterval(async()=>{
    try{
     const result=await sync({action:'read',id});
     if(!form.isConnected||active!==id||result.state!=='Pending')return;
     book.propose(id,result.kind,(result.unit/100).toFixed(2));mode='staff';refresh()
    }catch{if(form.isConnected)form.querySelector('[role=alert]').textContent='Unable to refresh. Check the practice server.'}
   },950)
  }else node.querySelector('a').onclick=e=>{e.preventDefault();mode='guest';refresh()}
 }
 if(received)form.querySelector('#staffOffer').onclick=()=>{mode='staff';refresh()};
 if(form.querySelector('#receivedMail'))showMail(form.querySelector('#receivedMail'),'workshop.received',book.partner(active));
 if(form.querySelector('#thanksMail'))showMail(form.querySelector('#thanksMail'),'workshop.completed',book.partner(active));
 if(r?.reply)showMail(form.querySelector('#decisionMail'),'workshop.'+r.decision.toLowerCase(),book.partner(active));
 if(host&&!sent)form.oninput=()=>{
  const data=new FormData(form);
  try{form.querySelector('output').textContent='Total '+usd(price(data.get('kind'),data.get('amount'),r.count).total)}
  catch{form.querySelector('output').textContent='Enter a positive amount with up to two decimal places.'}
 };
 const refresh=()=>{workshops(main);main.querySelector('h1').scrollIntoView()};
 main.querySelectorAll('[data-record]').forEach(b=>b.onclick=()=>{active=b.dataset.record;mode='inbox';refresh()});
 form.querySelector('[value="complete"]')?.setAttribute("formnovalidate","");
 form.onsubmit=async e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(form)),key=e.submitter?.value;
  if(!key||form.dataset.busy)return;
  form.dataset.busy='1';
  try{
   if(key==='invite'){
    const missing=['org','title','date','count'].filter(k=>!data[k]?.trim());
    if(missing.length){
     form.elements.namedItem(missing[0]).focus();
     throw Error('Complete these fields to open the partner view — '+missing.map(k=>({org:'host organization',title:'workshop title',date:'first date',count:'number of workshops'})[k]).join(', '));
    }
    if(form.querySelector('#previewBox').hidden){form.querySelector('#previewInvite').click();return}
    const id=book.invite(data);
    if(auth){
     const response=await sync({action:'invite',id,...book.partner(id)});
     links.set(id,response.offerLink)
    }
    active=id;mode='inbox';draft={};previous=null
   }
   else if(key==='propose'){book.propose(active,data.kind,data.amount);mode='thanks'}
   else if(['Approved','Declined'].includes(key)){if(auth)await sync({action:key,id:active});book.decide(active,key)}
   else if(key==='complete'){if(auth)await sync({action:key,id:active});book.complete(active)}
   else if(['draft','issue','receive'].includes(key))book[key](active,data.amount);
   refresh()
  }catch(error){const alert=form.querySelector('[role=alert]');alert.textContent=error.message;alert.scrollIntoView({block:'nearest'})}finally{delete form.dataset.busy}
 };
}
