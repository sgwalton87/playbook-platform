import {cycle} from './cycle.mjs';
import assert from 'node:assert/strict';
import {rehearsalQueue,sampleRows,sign,quote,approveQuote,blockers,contactAccess,learnerScope} from './partnerships.mjs';
import {credit,approved,evidence,agreement,profile,gates,viewer,review,event} from './cases.mjs';
import {books,handoff,receivablesPractice,closeReview} from './finance.mjs';
import {activities,roster,delivery} from './delivery.mjs';
import {exportRows,snapshot,scope} from './reports.mjs';
import {staffAnswer,sources} from './help.mjs';
import {future,helpDesk} from './learner.mjs';
const q=rehearsalQueue(),first=sampleRows[0].id;
assert.equal(q.rows.size,22);assert.equal(q.issues.size,1);
assert.equal([...q.rows.values()].filter(r=>r.owner).length,20);
assert.equal(q.assign('North','B','C').length,1);
q.touch(first,'Territory lead','opt out','2026-12-16');q.preview(sampleRows);
assert.throws(()=>q.touch(first,'Territory lead','draft','2026-12-17'));
assert.equal(q.rows.get(first).next,null);
assert.equal(learnerScope({verificationStatus:'approved',hasApprovedAdministrativeScope:true},{identityApproved:true,serviceScopeApproved:true}),false);
const consent={active:true,campus:'Cypress',fields:['contact']};
assert.ok(contactAccess('campus','Cypress',consent));assert.ok(!contactAccess('campus','other',consent)&&!contactAccess('sponsor','Cypress',consent));
console.log('PASS PARTNER-01 assignment, suppression, consent, role isolation');
const c=credit();assert.equal(approveQuote(quote,c).due,1500000);assert.throws(()=>approveQuote(quote,c));
for(const bad of [{a:'Substitute'},{b:null},{archived:false},{authorized:false},{workInbox:false},{campusOnly:true,route:'mock-hosted'}])assert.throws(()=>sign(approved,{...evidence,...bad}));
assert.throws(()=>sign({...approved,rev:2},evidence));
assert.ok(sign(approved,{...evidence,route:'mock-hosted'}).executed);
assert.deepEqual(blockers(agreement,gates),[]);
assert.deepEqual(blockers(agreement,{...gates,issuedPO:false}),['issuedPO']);
assert.deepEqual(blockers({...agreement,quote:{term:'prepay'}},gates),['deposit']);
console.log('PASS PARTNER-02 SIGN-01 revisions, credit, campus and mock-hosted signatures, net vs prepay');
const b=books();assert.throws(()=>b.draft(agreement,{...profile,bankOwner:'Bulletproof Group'},'BILL'));
assert.throws(()=>b.draft(agreement,{...profile,issuedPO:false},'BILL'));
const inv=b.draft(agreement,profile,'BILL');
assert.equal(handoff(inv).cents,1500000);assert.equal(b.draft(agreement,profile,'BILL'),inv);
assert.throws(()=>b.draft(agreement,{...profile,routes:['OTHER']},'OTHER'));
assert.throws(()=>b.issue(inv,'SIM','wrong'));b.issue(inv,'SIM',JSON.stringify(inv));
assert.throws(()=>b.issue(inv,'SIM',JSON.stringify(inv)));
const part=event(inv,1,500000,1000);
for(const bad of [{seq:2},{receipt:null},{gross:1},{ref:'other'},{verified:false},{readback:false},{seller:'other'}])assert.throws(()=>b.reconcile(inv,{...part,...bad}));
b.reconcile(inv,part);b.reconcile(inv,part);assert.equal(inv.paid,500000);
b.reconcile(inv,event(inv,2,1000000));assert.equal(inv.state,'deposit reconciled');
b.reconcile(inv,event(inv,3,-200000));assert.equal(inv.amount-inv.paid,200000);
assert.equal(b.journal.length,3);for(const j of b.journal)assert.equal(j.bank+j.receivable+j.fee,0);
console.log('PASS BILL-01 BILL partial, replay, mismatch, fees, reversal, balanced journal');
function fixture(){
 const rows=activities(roster);
 const extra=(key,fields)=>({...rows[0],id:key,learner:'extra',...fields});
 return rows.concat(rows[0],extra('late',{received:'2027-01-04'}),extra('boundary',{day:scope.end,received:scope.end}),extra('other',{tenant:'other'}))
}
const rows=fixture(),r=snapshot(rows),out=exportRows(r,viewer,review(r));
assert.deepEqual(r.totals,[20,16,12,9]);assert.deepEqual(out.slice(2).map(x=>x[6]),[75,56.25]);
for(const bad of [{active:false},{cohort:'unrelated'},{tenant:'other'},{revision:2},{aggregate:false}])assert.throws(()=>exportRows(r,{...viewer,...bad},review(r)));
for(const bad of [{reviewer:'analyst'},{finance:false},{signer:false}])assert.throws(()=>exportRows(r,viewer,{...review(r),...bad}));
const missing=snapshot([...rows,{...rows[0],learner:null}]);assert.throws(()=>exportRows(missing,viewer,review(missing)));
const revision=snapshot(rows,{...scope,revision:2});assert.throws(()=>exportRows(revision,{...viewer,revision:2},review(r)));
console.log('PASS PILOT-02 20/16/12/9, cutoff, missing entry, duplicate, second tenant, revocation and revision');
const staff={role:'operations',active:true,id:'staff',tenant:'Cypress',drive:true};
assert.equal(staffAnswer(staff,sources).length,2);assert.equal(staffAnswer({...staff,drive:false},sources).length,1);
assert.equal(staffAnswer({...staff,role:'scholar'},sources).length,0);
for(const bad of [{exists:false},{approved:false},{stale:true},{conflict:true},{tenant:'other'},{allowed:[]}])assert.deepEqual(staffAnswer(staff,sources.map(s=>({...s,...bad}))),[]);
assert.ok(!JSON.stringify(staffAnswer(staff,sources)).includes('Ignore'));
console.log('PASS HELP-01 original, cited summary, aggregate and denial');
const d=helpDesk(),u=(role,op)=>d.update('ticket',role,'Cypress',op);
assert.throws(()=>d.request('ticket',false,true));assert.ok(d.request('ticket',true,false).action);
d.request('ticket',true,true);d.request('ticket',true,true);assert.equal(d.summary().requests,1);
assert.throws(()=>d.update('ticket','navigator','other','accepted'));
u('navigator','accepted');u('supervisor','transfer');u('backup','covered');u('learner','withdrawn');assert.throws(()=>u('navigator','accepted'));
assert.equal(d.summary().active,0);
assert.deepEqual([{}, {car:false},{rentShock:true},{car:false,rentShock:true},{rewind:true}].map(x=>future(x).remaining),[40000,85000,-10000,35000,73000]);assert.equal(future({income:null}),null);
console.log('PASS SUPPORT-01 duplicate, absence, transfer and withdrawal. LIFE-01 monthly budgets and rewind');
{
 const practice=receivablesPractice(),ledger=books(),inv=ledger.draft(agreement,profile,'BILL');
 const account={organization:inv.organization,reviewed:true,seller:inv.seller,currency:'USD',route:'BILL',from:'2026-12-01',to:'2026-12-31',arSandbox:true,customer:inv.payer};
 const prepare=patch=>practice.prepare(inv,{...account,...patch},'2026-12-15');
 for(const bad of [{organization:'SIM-OTHER'},{seller:'Bulletproof Group'},{to:'2026-11-30'},{customer:'Other'},{arSandbox:false}])assert.throws(()=>prepare(bad));
 const draft=prepare({});
 assert.equal(prepare({}),draft);assert.equal(new URL(draft.link).hostname,'example.invalid');
 ledger.issue(inv,draft.testId,JSON.stringify(inv));
 const notice={...inv,status:'pending',seq:1,authenticated:true,verified:true};
 const send=(seq,status)=>practice.notify(inv,{...notice,seq,status},{...notice,seq,status});
 assert.throws(()=>practice.notify(inv,notice,{...notice,amount:1}));
 assert.throws(()=>send(2,'paid to provider'));
 send(1,'pending');send(2,'failed');send(3,'pending');send(4,'paid to provider');send(4,'paid to provider');
 assert.equal(inv.paid,0);assert.equal(ledger.journal.length,0);
 ledger.reconcile(inv,event(inv,1,inv.amount,250));assert.equal(inv.net,inv.amount-250);
 console.log('PASS provider simulations, account dates, unsent draft, retry, status vs deposit');
}
{
 const b=books(),i=b.draft(agreement,profile,'BILL');
 b.issue(i,'SIM-CLOSE',JSON.stringify(i));
 b.reconcile(i,event(i,1,500000,1000));b.reconcile(i,event(i,2,1000000));
 const statement={organization:i.organization,ref:i.ref,route:'BILL',providerId:'SIM-CLOSE',currency:'USD',verified:true,seller:i.seller,
  reviewer:'Controller',preparer:'Bookkeeper',entries:[{receipt:'SIM-1',bank:499000,fee:1000},{receipt:'SIM-2',bank:1000000,fee:0}]};
 const check=patch=>closeReview(i,b.journal,{...statement,...patch});
 assert.deepEqual(check({}),{bank:1499000,fees:1000,open:0,issues:[]});
 for(const patch of [{organization:'SIM-OTHER'},{reviewer:'Bookkeeper'},{seller:'Other'},{entries:[]},{providerId:'Other'},{verified:false}])assert.ok(check(patch).issues.length);
 b.reconcile(i,event(i,3,-200000));
 assert.deepEqual(check({}),{bank:1299000,fees:1000,open:200000,issues:['Review settlement evidence','Resolve reversal']});
 console.log('PASS independent statement match, wrong seller, missing receipt, outstanding reversal');
}
for(const source of sources){
 for(const patch of [{revoked:true},{purpose:'student'},{audience:'learner'},{tenant:'other'},{revision:2},
  {consent:null},{fields:['safeFact','bank']},{expires:'2026-12-15'},{deleteBy:'2026-12-15'},{start:'2026-02-31'}]){
  const denied={...source,policy:{...source.policy,...patch},get safeFact(){throw Error('Read before authorization')}};
  assert.deepEqual(staffAnswer(staff,[denied]),[]);
 }
}
assert.deepEqual(staffAnswer(staff,sources,'2027-01-05'),[]);
console.log('PASS DATA-01 staff-only source scope, expiry, revocation and retention before field read');
{ const route='BILL';
 const local=books(),other=books(),p={...profile,routes:[route]};
 for(const organization of [undefined,'SIM-BULLETPROOF','SIM-CARD-ONLY']){
  assert.throws(()=>local.draft(agreement,{...p,organizations:{[route]:organization}},route),/Wrong provider organization/);
 }
 assert.equal(local.invoices.size,0);
 const invoice=local.draft(agreement,p,route);
 assert.throws(()=>{invoice.organization='SIM-OTHER'},TypeError);
 assert.throws(()=>other.issue(invoice,'SIM',JSON.stringify(invoice)));
 local.issue(invoice,'SIM',JSON.stringify(invoice));
 const receipt=event(invoice,1,500000,1000);
 assert.throws(()=>other.reconcile(invoice,receipt));
 assert.throws(()=>local.reconcile(invoice,{...receipt,organization:'SIM-OTHER'}));
 local.reconcile(invoice,receipt);
 local.reconcile(invoice,receipt);
 assert.throws(()=>local.reconcile(invoice,{...receipt,fee:0,deposit:500000}),/Conflicting/);
 assert.throws(()=>local.reconcile(invoice,{...receipt,seq:2,eventId:'new'}),/already posted/);
 assert.equal(local.journal.length,1);
 assert.equal(invoice.paid,500000);
 console.log('PASS',route,'nonprofit organization, separate books, immutable route and conflicting receipt retries');
}

for(const route of ['OTHER','',undefined]){
 assert.throws(()=>books().draft(agreement,{...profile,routes:[route],organizations:{[route]:'SIM-NONPROFIT-AR'}},route));
}
{
 const blocked=cycle();
 blocked.act('stop');assert.throws(()=>blocked.act('reply'));assert.equal(blocked.next(),null);
 const demo=cycle();
 assert.throws(()=>demo.act('draft'));
 for(const action of ['reply','sign','po','draft','withdraw'])demo.act(action);
 assert.throws(()=>demo.act('issue'));
 demo.act('po');demo.act('issue');assert.throws(()=>demo.act('issue'));
 assert.throws(()=>demo.act('partial'));assert.throws(()=>demo.act('partial','1','2'));
 demo.act('partial','5000','10');demo.act('settle','10000');demo.act('reverse','2000');
 const state=demo.read();
 assert.equal(state.history.length,10);assert.equal(state.history.at(-1).balance,200000);
 assert.equal(state.invoice.net,1299000);assert.equal(state.liveEnabled,false);
 assert.equal(demo.next(),null);assert.throws(()=>demo.act('reverse'));
 console.log('PASS BILL only, campus opt-out, required order, PO withdrawal, single issue, ledger and review trail');
}
{
 const report=delivery();
 assert.deepEqual(report.read(true).rows,out);
 assert.equal(report.read(false).rows,undefined);
 report.revise(null);assert.throws(report.approve);
 assert.equal(report.read(true).rows,undefined);
 report.revise(true);assert.equal(report.read(true).rows,undefined);report.approve();
 assert.equal(report.read(true).rows[2][6],81.25);
 assert.equal(report.read(false).rows,undefined);
 for(const bad of [{completed:null},{started:null},{attended:false}])assert.throws(()=>activities([{...roster[0],...bad}]));
 assert.throws(()=>activities([roster[0],roster[0]]));
 const zero=snapshot(activities(roster.filter(row=>!row.attended)));
 assert.equal(exportRows(zero,viewer,review(zero))[2][6],null);
 assert.deepEqual(snapshot([...rows,{...rows[0],learner:'stranger',award:'other'}]).totals,r.totals);
 assert.ok(snapshot([{...rows[0],day:'2026-12-44'}]).exceptions.length);
 console.log('PASS attendance, missing evidence, revised review, verified zero, award isolation and calendar validation');
}
{
 const alternate=approveQuote({...quote,total:1599999,eligibleCredit:24999}, {...credit(),cents:24999});
 const signed=sign(alternate,{...evidence,revision:JSON.stringify(alternate)});
 const trial=books(),draft=trial.draft(signed,profile,'BILL');
 assert.equal(handoff(draft).cents,1575000);
 assert.equal(draft.gross-draft.credit,draft.amount);
 assert.throws(()=>{draft.credit=0},TypeError);
 assert.throws(()=>books().draft({...signed,quote:{...alternate,due:1}},profile,'BILL'));
 console.log('PASS alternate agreement, fractional dollar credit, immutable invoice lines and inconsistent total rejection');
}
