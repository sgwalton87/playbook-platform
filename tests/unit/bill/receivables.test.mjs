import {expect,it,vi} from 'vitest';
import {reconcile,refreshNext,snapshot} from '../../../lib/workshop-finance/reconcile.mjs';
import {invitation,guestId,dispatch} from '../../../lib/workshop-finance/mail.mjs';

const id='7ed42ecc-e218-47eb-b290-a658281bb289',org='008fictional';
const row={id,provider_org:org,state:'issuing',customer:'0cuTest',issue_day:'2026-12-01',due_day:'2026-12-30',title:'Money night',
 signed_ref:'terms',po_ref:'approved',unit_cents:15025,quantity:2,kind:'rate',total_cents:30050};
const line={quantity:2,price:150.25,description:row.title};
const payment={id:'0ipA',amount:100,date:'2026-12-02',status:'PAID'};
const invoice={id:'00eTest',recordStatus:'ACTIVE',archived:false,customerId:row.customer,invoiceNumber:'PB-'+id,invoiceDate:row.issue_day,
 dueDate:row.due_day,totalAmount:300.50,dueAmount:100.50,scheduledAmount:100,status:'PARTIAL_PAYMENT',invoiceLineItems:[line],payments:[payment,{...payment,id:'0ipB',status:'SCHEDULED'}]};
const env={BILL_ENVIRONMENT:'production',WORKSHOP_FINANCE_KEY:'a'.repeat(64),WORKSHOP_MAIL:'enabled',SMTP_USER:'test',SMTP_HOST:'example.invalid',SMTP_PASS:'test',
 ...Object.fromEntries(Object.entries({ORGANIZATION_ID:org,VERIFIED_ORG_AND_SCOPE:org,BANK_VERIFIED:org,USD_CONFIRMED:org,
 ACCESS:'Accounting data access',NO_ADDED_COST_CONFIRMED:'yes',CLIENT_ID:'test',CLIENT_SECRET:'test',CREATE_INVOICES:'enabled',READBACK:'enabled'})
 .map(([k,v])=>['BILL_PRODUCTION_'+k,v]))};
const issue={action:'issue',id,total:30050};
const bill=()=>vi.fn(async(url,opts)=>{
 if(url.endsWith('token'))return Response.json({token_type:'Bearer',access_token:'test'});
 if(url.endsWith(org))return Response.json({name:'Playbook Series Inc.',id:org,archived:false});
 if(url.endsWith('/invoices')&&opts.method==='POST')return Response.json({id:invoice.id},{status:201});
 if(url.endsWith('/'+invoice.id))return Response.json(invoice);
 throw Error('unexpected')
});
it('creates only the signed amount, suppresses BILL mail and reads back before recording',async()=>{
 const command=vi.fn(async()=>row),send=bill();
 await reconcile(issue,command,env,send);
 expect(JSON.parse(send.mock.calls[2][1].body)).toMatchObject({invoiceLineItems:[line],processingOptions:{sendEmail:false}});
 expect(command.mock.calls.map(c=>c[0])).toEqual(['authorize','reserve','sync']);
 expect(command.mock.calls[2][1]).toMatchObject({due:20050,scheduled:10000,payments:[{id:'0ipA',cents:10000}]});
});
it.each([{BILL_PRODUCTION_BANK_VERIFIED:''},{BILL_PRODUCTION_CREATE_INVOICES:''},{BILL_PRODUCTION_ACCESS:'Full access'},{BILL_PRODUCTION_NO_ADDED_COST_CONFIRMED:'no'}])('blocks unapproved creation without calling BILL',async patch=>{
 const send=bill();
 await expect(reconcile(issue,vi.fn(),{...env,...patch},send)).rejects.toThrow();
 expect(send).not.toHaveBeenCalled()
});
it('scheduler can only read the invoice selected by the database',async()=>{
 const command=vi.fn(async()=>({...row,state:'invoiced',invoice:invoice.id,last_attempt:'2026-12-02'})),send=bill();
 await refreshNext(command,{...env,BILL_PRODUCTION_CREATE_INVOICES:''},send);
 expect(send.mock.calls.map(x=>x[1].method)).toEqual(['POST','GET','GET']);
 expect(command.mock.calls.map(c=>c[0])).toEqual(['next_read','scheduled_sync'])
});
it('keeps a fully scheduled invoice outstanding until funds clear',()=>{
 const paymentInFlight={...payment,amount:300.50,status:'SCHEDULED'};
 const pending={...invoice,dueAmount:0,scheduledAmount:300.50,payments:[paymentInFlight],status:'SCHEDULED'};
 expect(snapshot(row,pending,invoice.id)).toMatchObject({due:30050,scheduled:30050,payments:[]});
 const cleared={...pending,scheduledAmount:0,payments:[{...paymentInFlight,status:'PAID'}],status:'PAID_IN_FULL'};
 expect(snapshot(row,cleared,invoice.id)).toMatchObject({due:0,scheduled:0,payments:[{cents:30050}]})
});
it.each([{scheduledAmount:0},{dueAmount:5},{customerId:'other'},{archived:true},{totalAmount:301},{invoiceLineItems:[{...line,price:1}]},
 {payments:[payment,payment]},{payments:[{...payment,status:'VOID'}]},{creditAmount:1},{currency:'EUR'}])('holds conflicting settlements',patch=>{
 expect(()=>snapshot(row,{...invoice,...patch},invoice.id)).toThrow()
});
it('verifies the guest link and rejects changes',()=>{
 const token=invitation(id,env.WORKSHOP_FINANCE_KEY);
 expect(guestId(token,env.WORKSHOP_FINANCE_KEY)).toBe(id);
 expect(()=>guestId('0'+token.slice(1),env.WORKSHOP_FINANCE_KEY)).toThrow()
});
it.each(['invited','approved','declined','received','completed'])('renders only authorized contact data for %s',async event=>{
 const email='host@example.invalid',command=vi.fn(async()=>({email,title:'Budget',org:'Test',date:'2026-01-04',count:2,total:1234500,notes:'staff only'}));
 const send=vi.fn(async()=>({accepted:[email]}));
 expect(await dispatch({id,event},command,env,send)).toBe('accepted');
 const message=send.mock.calls[0][0];
 expect(JSON.stringify(message)).not.toMatch(/1234500|staff only|TEST EMAIL|\$12,345/);
 expect(message.text.includes('https://app.playbookseriesinc.org/workshop-offer#')).toBe(event==='invited');
 expect(message.to).toBe(email)
});
it('holds an unknown SMTP result and leaves disabled mail queued',async()=>{
 const command=vi.fn(async()=>({email:'example@example.invalid'})),send=vi.fn(async()=>{throw Error()});
 const msg={id,event:'approved'};
 expect(await dispatch(msg,command,{},send)).toBe('queued');expect(command).not.toHaveBeenCalled();
 expect(await dispatch(msg,command,env,send)).toBe('unknown');
 expect(send).toHaveBeenCalledTimes(1)
});
