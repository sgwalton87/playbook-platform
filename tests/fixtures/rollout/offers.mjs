import {requireCheck,sign} from './partnerships.mjs';
import {books} from './finance.mjs';
import {profile,event} from './cases.mjs';

export const usd=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export function cents(input){
 const value=String(input).trim();
 requireCheck(/^\d+(\.\d{1,2})?$/.test(value),'Enter a positive dollar amount with up to two decimal places.');
 const [whole,fraction='']=value.split('.');
 const amount=Number(whole+fraction.padEnd(2,'0'));
 requireCheck(Number.isSafeInteger(amount)&&amount>0,'Check the amount.');
 return amount
}
const clean=value=>{
 requireCheck(typeof value==='string'&&value.trim()&&!/[\r\n]/.test(value),'Enter the organization and workshop.');
 return value.trim().replace(/\s+/g,' ')
};
export function price(kind,amount,count){
 requireCheck(['rate','honorarium'].includes(kind),'Select an offer type.');
 const unit=cents(amount),total=kind==='rate'?unit*count:unit;
 requireCheck(Number.isSafeInteger(total),'Check the workshop total.');
 return {kind,unit,total}
}
export function offerBook(clock=()=>new Date()){
 const records=new Map(),ledger=books(),messages=new Map();
 let through;
 function invite({org,title,date,count,target}){
  const at=clock(),name=clean(org),workshop=clean(title);
  requireCheck(!through||at<through,'Year one ended. Review the pricing policy before inviting more partners.');
  requireCheck(/^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date,'Select the first workshop date.');
  requireCheck(/^\d+$/.test(String(count))&&Number.isSafeInteger(+count)&&+count>0,'Use a whole number of workshops.');
  const key=name.toLowerCase(),id='WS-'+(records.size+1);
  requireCheck(![...records.values()].some(r=>r.key===key&&r.title.toLowerCase()===workshop.toLowerCase()&&r.date===date),'This workshop is already in the register.');
  const entry={id,key,org:name,title:workshop,date,count:+count,target:target?.trim()?cents(target):null,state:'Invited',invited:at.toISOString()};
  if(!through){through=new Date(at);through.setUTCFullYear(at.getUTCFullYear()+1)}
  records.set(id,entry);
  messages.set(id+'-invite',invitation(entry));
  return id
 }
 function get(id,state){
  const r=records.get(id);
  requireCheck(r&&(!state||r.state===state),'This action is no longer available.');
  return r
 }
 function partner(id){
  const {org,title,count,date,state}=get(id);
  return {org,title,count,date,state}
 }
 function propose(id,kind,amount){
  const r=get(id,'Invited');
  Object.assign(r,price(kind,amount,r.count),{state:'Pending',submitted:clock().toISOString()})
 }
 function decide(id,decision){
  const r=get(id,'Pending');
  requireCheck(['Approved','Declined'].includes(decision),'Choose approve or decline.');
  const amount=usd(r.total)+(r.kind==='rate'?' total at '+usd(r.unit)+' per workshop':' total honorarium');
  const response=decision==='Approved'?`We accept your proposed ${amount}. We’ll follow up with an agreement to confirm the booking. No payment is due now.`:
    `We’re unable to accept your proposed ${amount} for this event. We appreciate your invitation and hope to work together in the future.`;
  messages.set(id+'-decision',`Hello ${r.org},\n\nThank you for inviting Playbook Series Inc. to lead “${r.title}” starting ${r.date}. ${response}\n\nPlaybook Series Inc.`);
  Object.assign(r,{state:decision,decision,decided:clock().toISOString()})
 }
 function draft(id){
  const r=get(id,'Approved');
  const q=Object.freeze({id,rev:1,kind:'workshop',campus:r.org,seller:profile.seller,currency:profile.currency,
   scope:r.title+' · '+r.date+' · '+r.count+(r.count===1?' workshop':' workshops'),term:'As agreed',total:r.total,due:r.total,credit:0,eligibleCredit:0,
   campusSigner:'Simulated host',sellerSigner:'Simulated officer'});
  const signed=sign(q,{route:'mock-hosted',ref:'SIM-'+id,revision:JSON.stringify(q),a:q.campusSigner,b:q.sellerSigner,
   authorized:true,independentChannel:true,workInbox:true,archived:true,reviewed:true,current:true});
  r.invoice=ledger.draft(signed,profile,'BILL');r.state='Draft';r.drafted=clock().toISOString()
 }
 function issue(id){
  const r=get(id,'Draft');
  ledger.issue(r.invoice,'SIM-'+id,JSON.stringify(r.invoice));
  r.state='Issued';r.issued=clock().toISOString()
 }
 function receive(id,amount){
  const r=get(id,'Issued'),inv=r.invoice,seq=inv.seq+1;
  const gross=cents(amount);
  ledger.reconcile(inv,{...event(inv,seq,gross),eventId:id+'-E'+seq,receipt:id+'-'+seq});
  (r.receipts??=[]).push({at:clock().toISOString(),gross});
  if(inv.paid===inv.amount)r.state='Paid'
 }
 function list(){
  return [...records.values()].map(({invoice,...r})=>structuredClone({...r,paid:invoice?.paid??0,ref:invoice?.ref,
    invitation:messages.get(r.id+'-invite'),reply:messages.get(r.id+'-decision')}))
 }
 return {invite,partner,propose,decide,draft,issue,receive,list}
}
export function summary(rows){
 const groups=new Map();
 for(const r of rows){
  if(!groups.has(r.key))groups.set(r.key,{org:r.org,invitations:0,offers:0,approved:0,declined:0,proposed:0,accepted:0,received:0,payments:0,waits:[],collection:[]});
  const g=groups.get(r.key);
  g.invitations++;
  if(r.submitted){g.offers++;g.proposed+=r.total;g.waits.push(Date.parse(r.submitted)-Date.parse(r.invited))}
  if(r.decision==='Approved'){g.approved++;g.accepted+=r.total}
  if(r.decision==='Declined')g.declined++;
  g.received+=r.paid;g.payments+=r.receipts?.length??0;
  if(r.state==='Paid')g.collection.push(Date.parse(r.receipts.at(-1).at)-Date.parse(r.issued))
 }
 return [...groups.values()]
}

export const invitation=entry=>`Hello ${entry.org},\n\nPlaybook Series Inc. would love to lead “${entry.title}” starting ${entry.date} (${entry.count} workshop${entry.count===1?'':'s'}). What fee per workshop or total honorarium would your organization like to propose? Please submit one amount in USD. We’ll reply with a decision. Dates and booking are subject to a signed agreement.\n\nPlaybook Series Inc.`;
