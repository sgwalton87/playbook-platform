import {queue,requireCheck,sign} from './partnerships.mjs';
import {approved,evidence,profile,event} from './cases.mjs';
import {books,receivablesPractice} from './finance.mjs';

import {cents} from './pricing.mjs';
const tasks=[
 ['reply','Partnerships','Record campus interest','Campus reply recorded'],
 ['sign','Contracts','Check both signatures','Agreement verified'],
 ['po','Procurement','Confirm issued purchase order','Purchase order confirmed'],
 ['draft','Bookkeeper','Prepare unsent BILL draft','Unsent draft prepared'],
 ['issue','Finance','Approve simulated invoice','Test invoice issued'],
 ['partial','Bookkeeper','Post partial receipt and fee','Partial receipt posted'],
 ['settle','Bookkeeper','Post remaining balance','Balance settled'],
 ['reverse','Controller','Simulate a partial reversal','Reversal requires review']
].map(([id,owner,label,done])=>Object.freeze({id,owner,label,done}));

export function cycle(){
 const outreach=queue(),ledger=books(),practice=receivablesPractice(),history=[];
 const campus='CA-TEST-900',day='2026-12-15';
 outreach.preview([{id:campus,name:approved.campus,areas:['Campus'],verified:true,sourceDate:day,fit:1}]);
 outreach.assign('Campus','Partnerships','Backup');
 let contract,invoice,draft,po=false,stopped=false,index=0;
 const next=()=>stopped?null:(!po&&index>=3&&index<=4?tasks[2]:tasks[index]??null);
 function record(task){
  history.push(Object.freeze({sequence:history.length+1,owner:task.owner,action:task.done,ref:approved.id,
   revision:approved.rev,balance:invoice?.providerId?invoice.amount-invoice.paid:null}));
 }
 function act(id,amount,fee){
  const task=next();
  if(id==='stop'&&task?.id==='reply'){
   outreach.touch(campus,'Partnerships','opt out',day);
   stopped=true;record({owner:'Partnerships',done:'Campus opted out'});return
  }
  if(id==='withdraw'&&po&&index<=4){
   po=false;record({owner:'Procurement',done:'Purchase order withdrawn'});return
  }
  requireCheck(task && task.id===id,'Step unavailable');
  if(id==='reply')outreach.touch(campus,task.owner,'reply',day);
  if(id==='sign')contract=sign(approved,evidence);
  if(id==='po')po=true;
  if(id==='draft'){
   invoice=ledger.draft(contract,{...profile,issuedPO:po},'BILL');
   draft=practice.prepare(invoice,{reviewed:true,route:'BILL',organization:profile.organizations.BILL,
    seller:profile.seller,currency:profile.currency,from:'2026-12-01',to:'2026-12-31',arSandbox:true,customer:approved.campus},day);
  }
  if(id==='issue')ledger.issue(invoice,draft.testId,JSON.stringify(invoice));
  if(['partial','settle','reverse'].includes(id)){
   const gross=cents(amount),cost=id==='reverse'||!fee||/^0+([.]0{1,2})?$/.test(fee)?0:cents(fee);
   requireCheck(cost<=gross,'Fee exceeds payment');
   ledger.reconcile(invoice,event(invoice,invoice.seq+1,id==='reverse'?-gross:gross,cost));
   if(id!=='reverse'){
    index=invoice.paid===invoice.amount?7:6;
    record({...task,done:'Manual practice receipt'});return
   }
  }
  if(id!=='po'||index===2)index++;
  record(task)
 }
 return {act,next,read:()=>({po,stopped,signed:!!contract,invoice:invoice&&{...invoice},history:[...history],
  journal:[...ledger.journal],completed:index-(index>=3&&!po?1:0),total:tasks.length,liveEnabled:false})}
}
