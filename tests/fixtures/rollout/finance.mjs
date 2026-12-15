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

// Provider-neutral simulation only. No notification can post cash.
export function receivablesPractice(){
 const prepared=new Map(),states=new Map();
 function prepare(inv,account,day){
  requireCheck(account?.reviewed && account.seller===inv.seller && account.currency===inv.currency &&
   account.route===inv.route && /^\d{4}-\d{2}-\d{2}$/.test(day) && account.from<=day && day<=account.to,
   'Confirm current seller account');
  const bill=inv.route==='BILL';
  requireCheck(bill ? account.arSandbox && account.customer===inv.payer : inv.route==='Lili' && account.manual,
   'Provider scope blocked');
  const summary=handoff(inv),key=JSON.stringify([inv.seller,inv.ref]);
  const old=prepared.get(key);
  if(old){requireCheck(old.version===JSON.stringify(summary),'Conflicting invoice');return old}
  const result=Object.freeze({version:JSON.stringify(summary),customer:inv.payer,unsent:true,
   testId:bill?'SIM-AR-'+inv.ref:null,link:bill?'https://example.invalid/pay/'+encodeURIComponent(inv.ref):null});
  prepared.set(key,result);return result
 }
 function notify(inv,notice,readback){
  const key=JSON.stringify([inv.seller,inv.ref]);
  requireCheck(inv.providerId && inv.state==='issued' && notice.authenticated && readback.verified &&
   [notice,readback].every(x=>x.providerId===inv.providerId && x.route===inv.route && x.seller===inv.seller &&
    x.ref===inv.ref && x.currency===inv.currency && x.amount===inv.amount) &&
   readback.status===notice.status && notice.seq===readback.seq,'Readback mismatch');
  const old=states.get(key);
  if(old?.seq===notice.seq && old.status===notice.status)return old;
  const allowed={issued:['pending','failed','void'],pending:['paid to provider','failed'],failed:['pending','void']};
  requireCheck(notice.seq===(old?.seq??0)+1 && allowed[old?.status??'issued']?.includes(notice.status),'Review provider order');
  const state=Object.freeze({status:notice.status,seq:notice.seq});
  states.set(key,state);return state
 }
 return {prepare,notify}
}

// One fictional milestone. The independent reviewer compares the statement with the ledger.
export function closeReview(inv,journal,statement){
 const lines=journal.filter(row=>row.ref===inv.ref);
 const sum=field=>lines.reduce((total,row)=>total+row[field],0);
 const bank=sum('bank'),fees=sum('fee'),open=inv.amount+sum('receivable');
 const issues=[];
 if(lines.some(row=>row.bank+row.fee+row.receivable!==0)||bank!==inv.net||fees!==inv.fees||
    open!==inv.amount-inv.paid||new Set(lines.map(row=>row.receipt)).size!==lines.length)issues.push('Review journal');
 if(!statement?.verified||!statement.reviewer||!statement.preparer||statement.preparer===statement.reviewer||
    statement.seller!==inv.seller||statement.currency!==inv.currency||statement.ref!==inv.ref||
    statement.providerId!==inv.providerId||statement.route!==inv.route||!inv.providerId||
    !Array.isArray(statement.entries)||statement.entries.length!==lines.length||
    lines.some(row=>!statement.entries.some(x=>x.receipt===row.receipt&&x.bank===row.bank&&x.fee===row.fee)))issues.push('Review settlement evidence');
 if(inv.state==='reversed')issues.push('Resolve reversal');
 return {bank,fees,open,issues}
}
