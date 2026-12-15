import {connectBill} from './bill.mjs';
const requireMatch=ok=>{if(!ok)throw Error('BILL reconciliation needs review')};
const cents=value=>{
 requireMatch(typeof value==='number'&&Number.isFinite(value)&&value>=0);
 const scaled=Math.round(value*100);
 requireMatch(Number.isSafeInteger(scaled)&&scaled/100===value);
 return scaled
};
export function invoiceBody(row){
 requireMatch(row.state==='issuing'&&row.signed_ref&&row.po_ref&&/^0cu[a-zA-Z0-9]+$/.test(row.customer));
 const quantity=row.kind==='rate'?row.quantity:1;
 requireMatch(cents(row.unit_cents/100)*quantity===row.total_cents&&row.total_cents>0);
 return {invoiceNumber:'PB-'+row.id,invoiceDate:row.issue_day,dueDate:row.due_day,
  customer:{id:row.customer,invoiceCurrency:'USD'},
  invoiceLineItems:[{description:row.title,price:row.unit_cents/100,quantity,taxable:false}],
  processingOptions:{sendEmail:false}}
}
export function snapshot(row,invoice,key){
 const line=invoice.invoiceLineItems?.[0],qty=row.kind==='rate'?row.quantity:1;
 requireMatch(/^00e[A-Za-z0-9]+$/.test(key)&&invoice.id===key&&invoice.archived===false&&
   invoice.recordStatus==='ACTIVE'&&invoice.customerId===row.customer&&invoice.invoiceNumber==='PB-'+row.id&&
   invoice.invoiceDate===row.issue_day&&invoice.dueDate===row.due_day&&
   (!invoice.currency||invoice.currency==='USD')&&(!invoice.exchangeRate||invoice.exchangeRate===1)&&
   ['OPEN','PARTIAL_PAYMENT','PAID_IN_FULL','SCHEDULED'].includes(invoice.status)&&
   cents(invoice.totalAmount)===row.total_cents&&cents(invoice.creditAmount??0)===0&&
   cents(invoice.salesTaxTotal??0)===0&&invoice.invoiceLineItems?.length===1&&line.quantity===qty&&
   line.description===row.title&&cents(line.price)===row.unit_cents);
 const seen=new Set(),payments=[];
 let paid=0,pending=0;
 for(const p of invoice.payments??[]){
  requireMatch(/^0ip[A-Za-z0-9]+$/.test(p.id)&&!seen.has(p.id));
  seen.add(p.id);
  if(['CANCELED','VOID'].includes(p.status))continue;
  if(['INITIATED','SCHEDULED'].includes(p.status)){
   const amount=cents(p.amount);
   requireMatch(amount>0);
   pending+=amount;
   continue
  }
  requireMatch(p.status==='PAID'&&/^\d{4}-\d\d-\d\d$/.test(p.date)&&cents(p.amount)>0);
  const amount=cents(p.amount);
  payments.push({id:p.id,cents:amount,day:p.date});paid+=amount
 }
 // BILL already subtracts scheduled funds from its dueAmount. They remain
 // outstanding in the register until BILL reports a PAID allocation.
 const scheduled=cents(invoice.scheduledAmount??0);
 const due=cents(invoice.dueAmount)+scheduled;
 requireMatch(scheduled===pending&&Number.isSafeInteger(due));
 requireMatch(Number.isSafeInteger(paid)&&row.total_cents-paid===due&&(invoice.status==='PAID_IN_FULL')===(due===0));
 return {id:row.id,org:row.provider_org,invoice:key,payments,due,scheduled}
}
export async function reconcile(input,command,env,request=fetch){
 const create=input.action==='issue';
 requireMatch(env.BILL_ENVIRONMENT==='production'&&env.BILL_PRODUCTION_READBACK==='enabled'&&
  env.BILL_PRODUCTION_USD_CONFIRMED===env.BILL_PRODUCTION_ORGANIZATION_ID);
 if(create)requireMatch(env.BILL_PRODUCTION_CREATE_INVOICES==='enabled'&&
  env.BILL_PRODUCTION_BANK_VERIFIED===env.BILL_PRODUCTION_ORGANIZATION_ID);
 // Check staff membership before requesting provider credentials.
 await command('authorize',{});
 const api=await connectBill(env,request);
 const row=await command(create?'reserve':'read',{id:input.id,total:input.total,org:api.id});
 try{
  requireMatch(row.provider_org===api.id);
  const key=create?(await api.create(invoiceBody(row))).id:row.invoice||input.invoice;
  const current=await api.invoice(key);
  await command('sync',snapshot(row,current,key));
 }catch{
  await command('hold',{id:row.id});
  throw Error('Reconciliation held')
 }
}

// One existing invoice per authorized invocation. The caller cannot choose an account,
// submit a payment amount or request a provider write.
export async function refreshNext(command,env,request=fetch){
 const org=env.BILL_PRODUCTION_ORGANIZATION_ID;
 requireMatch(env.BILL_ENVIRONMENT==='production'&&env.BILL_PRODUCTION_READBACK==='enabled'&&
   /^008[A-Za-z0-9]+$/.test(org)&&env.BILL_PRODUCTION_USD_CONFIRMED===org);
 const row=await command('next_read',{org});
 if(!row.id)return 'idle';
 const attempt=row.last_attempt;
 try{
  requireMatch(row.state==='invoiced'&&row.provider_org===org&&attempt);
  const api=await connectBill(env,request);
  const invoice=await api.invoice(row.invoice);
  await command('scheduled_sync',{...snapshot(row,invoice,row.invoice),attempt});
  return 'checked'
 }catch{
  await command('scheduled_hold',{id:row.id,attempt});
  throw Error('Reconciliation held')
 }
}
