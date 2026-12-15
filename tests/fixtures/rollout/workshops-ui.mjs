import {invitation,offerBook,summary,usd,price} from './offers.mjs';

const book=offerBook();
let active;
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const field=(name,label,type='text',attrs='required')=>
 '<label>'+label+'<input name="'+name+'" type="'+type+'" '+attrs+'></label>';
const action=(key,label)=>'<button type="submit" name="action" value="'+key+'">'+label+'</button>';
const days=times=>times.length?(times.reduce((a,b)=>a+b,0)/times.length/86400000).toFixed(1)+' days':'—';
const email=(label,text)=>'<details open><summary>'+label+' · unsent</summary><pre>'+escape(text)+'</pre></details>';
const identifier=r=>escape(r.org)+' · '+escape(r.title)+' · '+r.date+' · '+r.count+(r.count===1?' workshop':' workshops');

export function workshops(main){
 const rows=book.list(), r=rows.find(item=>item.id===active);
 const host=r?.state==='Invited';
 let h='<small>Year one · '+(host?'Partner preview':'Playbook staff')+'</small>';
 if(!r){
  h+='<h1>Community workshops</h1><p>Invite a host to suggest a fee per workshop or one honorarium for the series. Review their offer once.</p>'+
   field('org','Host organization')+field('title','Workshop title')+
   field('date','First workshop date','date')+field('count','Number of workshops','number','required min="1" step="1" value="1"')+
   field('target','Internal goal for the full booking in USD (optional)','text','inputmode="decimal"')+'<article class="invoice"><small>Invitation preview · unsent</small><pre id="letter"></pre></article>'+
   action('invite','Preview invitation')+'<button type="button" id="example">Use a fictional example</button>';
 }else if(host){
  const p=book.partner(active);
  h+='<h1>What can your organization offer?</h1><p>'+identifier(p)+'</p>'+email('Invitation',r.invitation)+
   '<label>Offer type<select name="kind"><option value="rate">Fee per workshop</option><option value="honorarium">One honorarium for all workshops</option></select></label>'+
   field('amount','Your offer in USD','text','required inputmode="decimal"')+
   '<p><output>Enter an amount to see the full total.</output></p><p>Submit once. Playbook will accept or decline. A signed agreement confirms the booking.</p>'+action('propose','Submit practice offer');
 }else{
  h+='<h1>'+r.state+'</h1><p>'+identifier(r)+'</p><section class="task"><b>'+usd(r.total)+'</b> · '+
   (r.kind==='rate'?usd(r.unit)+' per workshop':'Total honorarium')+
   (r.target?'<p>Private goal '+usd(r.target)+' · Difference '+usd(r.total-r.target)+'</p>':'')+'</section>';
  if(r.state==='Pending')h+=action('Approved','Approve')+action('Declined','Decline');
  if(r.reply)h+=email('Decision email',r.reply);
  if(r.state==='Approved')h+=action('draft','Simulate signed terms and PO · Draft invoice');
  if(r.ref)h+='<p>'+r.ref+' · Paid '+usd(r.paid)+' · Balance '+usd(r.total-r.paid)+'</p>';
  if(r.state==='Draft')h+=action('issue','Simulate issuing invoice');
  if(r.state==='Issued')h+=field('amount','Payment received in USD','text','required inputmode="decimal"')+action('receive','Record practice payment');
  h+='<h2>Timeline</h2>'+[['Invited',r.invited],['Offered',r.submitted],[r.decision,r.decided],['Drafted',r.drafted],['Issued',r.issued],
    ...(r.receipts??[]).map(x=>['Received '+usd(x.gross),x.at])].filter(x=>x[1]).map(([label,at])=>'<p>'+label+' · '+new Date(at).toLocaleString()+'</p>').join('');
 }
 const history=host||!rows.length?'':'<h2>Partner history</h2>'+summary(rows).map(g=>
  '<article class="invoice"><h3>'+escape(g.org)+'</h3><p>'+g.invitations+' invited · '+g.offers+' offers · '+g.approved+' approved · '+g.declined+' declined</p><p>Proposed '+usd(g.proposed)+' · Accepted '+usd(g.accepted)+' · Received '+usd(g.received)+' across '+g.payments+' payments</p><p>Average time to offer '+days(g.waits)+' · Invoice to full payment '+days(g.collection)+'</p></article>').join('')+
 rows.map(item=>'<button type="button" data-record="'+item.id+'">'+identifier(item)+' · '+item.state+'</button>').join('');
 main.innerHTML='<div class="work"><form novalidate>'+h+'<p role="alert"></p></form>'+
 (r?'<button type="button" data-record="">'+(host?'Exit partner preview':'New invitation')+'</button>':'')+
 history+'<p>Practice only. Use fictional data. Reloading clears the session. Emails and invoices stay here.</p></div>';
 const form=main.querySelector('form');
 if(!r){
  const preview=()=>{
   const data=Object.fromEntries(new FormData(form));
   form.querySelector('#letter').textContent=invitation({org:data.org.trim()||'[Organization]',title:data.title.trim()||'[Workshop]',date:data.date||'[First date]',count:+data.count||1});
  };
  form.oninput=preview;
  form.querySelector('#example').onclick=()=>{
   const values={org:'Cypress Family Center',title:'Family money night',date:'2027-05-15',count:'2'};
   for(const [k,v] of Object.entries(values))form.elements.namedItem(k).value=v;
   preview()
  };
  preview()
 }
 if(host)form.oninput=()=>{
  const data=new FormData(form);
  try{form.querySelector('output').textContent='Total '+usd(price(data.get('kind'),data.get('amount'),r.count).total)}
  catch{form.querySelector('output').textContent='Enter a positive amount with up to two decimal places.'}
 };
 const refresh=()=>{workshops(main);main.querySelector('h1').scrollIntoView()};
 main.querySelectorAll('[data-record]').forEach(b=>b.onclick=()=>{active=b.dataset.record;refresh()});
 form.onsubmit=e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(form)),key=e.submitter?.value;
  try{
   if(key==='invite'){
    const missing=['org','title','date','count'].filter(k=>!data[k]?.trim());
    if(missing.length){
     form.elements.namedItem(missing[0]).focus();
     throw Error('Complete these fields to open the partner view — '+missing.map(k=>({org:'host organization',title:'workshop title',date:'first date',count:'number of workshops'})[k]).join(', '));
    }
    active=book.invite(data)
   }
   else if(key==='propose')book.propose(active,data.kind,data.amount);
   else if(['Approved','Declined'].includes(key))book.decide(active,key);
   else if(['draft','issue','receive'].includes(key))book[key](active,data.amount);
   refresh()
  }catch(error){const alert=form.querySelector('[role=alert]');alert.textContent=error.message;alert.scrollIntoView({block:'nearest'})}
 };
}
