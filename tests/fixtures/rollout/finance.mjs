import {requireCheck} from './partnerships.mjs';
// All amounts in USD cents. No remote requests, credentials or account identifiers.
export function books(){
 const invoices=new Map(),providerIds=new Set(),journal=[],events=new Set();
 function draft(contract,profile,route){
  const q=contract.quote;
  requireCheck(contract.executed&&contract.ref&&profile.verified&&profile.issuedPO&&
   [profile.seller,profile.bankOwner,profile.payee].every(x=>x===q.seller)&&profile.currency===q.currency&&
   profile.routes.includes(route)&&['BILL','Lili'].includes(route)&&profile.financeApproved,'Entity or PO blocked');
  const ref=q.id+'-annual';
  const prior=invoices.get(ref);
  if(prior){requireCheck(prior.route===route&&prior.revision===JSON.stringify(q),'Already invoiced');return prior}
  const inv={ref,route,revision:JSON.stringify(q),amount:q.due,seller:q.seller,payer:q.campus,currency:q.currency,
   terms:q.term,state:'draft',providerId:null,paid:0,net:0,fees:0,seq:0};
  invoices.set(ref,inv);return inv
 }
 function issue(inv,providerId,approved){
  requireCheck(approved===JSON.stringify(inv)&&inv.state==='draft'&&providerId&&!providerIds.has(providerId),'Finance review required');
  providerIds.add(providerId);inv.providerId=providerId;inv.state='issued'
 }
 function reconcile(inv,e){
  requireCheck(inv.providerId&&e.route===inv.route&&e.providerId===inv.providerId&&e.ref===inv.ref&&e.seller===inv.seller&&
   e.currency===inv.currency&&e.verified&&e.readback&&e.eventId&&e.receipt,'Receipt mismatch');
  const key=JSON.stringify([e.route,e.providerId,e.eventId]);
  if(events.has(key))return;
  requireCheck(e.seq===inv.seq+1,'Review event order');
  const {gross,fee,deposit}=e;
  requireCheck([gross,fee,deposit].every(Number.isSafeInteger)&&fee>=0&&gross-fee===deposit&&
   inv.paid+gross>=0&&inv.paid+gross<=inv.amount&&gross!==0,'Unbalanced receipt');
  const delta=Object.freeze({ref:inv.ref,event:e.eventId,receipt:e.receipt,bank:deposit,fee,receivable:-gross});
  journal.push(delta);events.add(key);inv.seq=e.seq;inv.paid+=gross;inv.net+=deposit;inv.fees+=fee;
  inv.state=gross<0?'reversed':inv.paid===inv.amount?'deposit reconciled':'partially paid'
 }
 return {draft,issue,reconcile,journal,invoices}
}
export function handoff(inv){
 requireCheck(inv.state==='draft','Draft required');
 const summary={seller:inv.seller,payer:inv.payer,reference:inv.ref,cents:inv.amount,currency:inv.currency,terms:inv.terms};
 return inv.route==='BILL'?{...summary,mode:'BILL v3 AR simulation',steps:['Verify customer','Prepare unsent invoice','Review hosted link privately']}:
 {...summary,mode:'Lili manual rehearsal',steps:['Finance prepares invoice in Lili','Record provider ID','Verify receipt and net deposit']};
}
