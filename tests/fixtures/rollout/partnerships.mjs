import {districtAuthorityReady} from '../../../lib/district-verification/policy.ts';
import {communityPartnerAuthorityReady} from '../../../lib/community-partner-verification/policy.ts';

export function requireCheck(ok,reason){if(!ok)throw Error(reason)}
export function queue(){
 const undoable=new Map(),rows=new Map(),issues=new Set(),history=[];
 function preview(input){
  for(const r of input){
   if(!/^CA-TEST-\d{3}$/.test(r.id)||!r.verified||!r.sourceDate){issues.add(r.key);continue}
   const old=rows.get(r.id);
   if(old){if(old.name!==r.name)issues.add(r.key);if(r.stop){old.stop=true;undoable.delete(r.id)};continue}
   rows.set(r.id,{...r,stage:'Ready',owner:null,next:null});
  }
 }
 function assign(territory,owner,backup,limit=20){
  requireCheck(owner&&backup&&owner!==backup&&[20,50].includes(limit),'Check owners and capacity');
  const available=[...rows.values()].filter(r=>r.areas.includes(territory)&&!r.stop&&!r.owner)
   .sort((a,b)=>b.fit-a.fit||a.id.localeCompare(b.id)).slice(0,limit);
  for(const r of available)Object.assign(r,{owner,backup,next:'Review introduction',due:'2027-01-08'});
  return available;
 }
 function touch(id,by,outcome,at){
  const r=rows.get(id);
  requireCheck(r&&r.owner===by&&!r.stop&&['draft','reply','bounce','opt out','pause'].includes(outcome),'Suppressed or not assigned');
  if(outcome!=="opt out"&&history.some(x=>x.id===id&&x.at===at&&x.outcome===outcome))return;
  if(outcome==='opt out')undoable.set(id,{next:r.next,due:r.due,stage:r.stage});
  if(outcome==='reply')r.stage='In conversation';
  if(outcome!=='draft'){r.next=null;r.due=null;r.stop=outcome!=='reply'}
  history.push(Object.freeze({id,by,at,method:'simulation',outcome,next:r.next}));
 }
 function undo(id,by,at){
  const r=rows.get(id);
  requireCheck(r?.stop&&r.owner===by&&undoable.has(id),'Only a simulated opt-out can be undone');
  Object.assign(r,undoable.get(id),{stop:false});undoable.delete(id);
  history.push(Object.freeze({id,by,at,method:'simulation',outcome:'Undo simulated opt-out',next:r.next}));
 }
 return {preview,assign,touch,rows,issues,history,undo,canUndo:id=>undoable.has(id)};
}
const programs=[
 ['College planning','high school juniors','College Roadmap','compare two routes after high school and identify one admissions question for a counselor'],
 ['Financial aid','seniors and caregivers','Cash for College','organize the documents they may need and identify where to get application help'],
 ['Everyday budgeting','students and families','Family Money Night','build a monthly spending plan and choose one savings goal'],
 ['Career exploration','high school students','Life Lab','compare college and work using take-home pay, training costs and monthly expenses'],
 ['Community safety','student leaders','Safe Communities','practice responding to bullying and identify a trusted adult'],
 ['Dual enrollment','students and caregivers','College Credit in High School','prepare questions for a counselor about eligibility, deadlines and course fit']
];
export const sampleRows=Array.from({length:23},(_,i)=>({
 id:'CA-TEST-'+String(i+1).padStart(3,'0'),key:'source-'+i,name:'Cypress district '+(i+1),areas:['Bay','North'],fit:24-i,
 verified:i!==22,stop:i===21,sourceDate:'2026-12-'+String(1+i%14).padStart(2,'0'),
 focus:programs[i%programs.length][0],audience:programs[i%programs.length][1],
 workshop:programs[i%programs.length][2],goal:programs[i%programs.length][3]
}));
export function rehearsalQueue(){
 const q=queue();q.preview([...sampleRows,...sampleRows]);q.assign('Bay','Territory lead','Backup');
 for(const [i,item] of [...q.rows.values()].entries()){
  if(!item.owner)continue;
  item.next='Review introduction · '+item.workshop;
  item.due='2027-01-'+String(8+i).padStart(2,'0')
 }
 q.touch(sampleRows[0].id,'Territory lead','draft','2026-12-15');
 return q
}
export function contactAccess(role,tenant,consent){
 return role==='campus'&&consent?.active===true&&consent.campus===tenant&&consent.fields.includes('contact')
}
export function learnerScope(district,partner){
 return districtAuthorityReady(district)&&communityPartnerAuthorityReady(partner)
}
export const quote=Object.freeze({id:'CY-01',rev:1,campus:'Cypress Bay University',seller:'Playbook Series Inc.',currency:'USD',
 total:2500000,eligibleCredit:1000000,creditAllowed:true,term:'net30',scope:'One campus, two California campaigns',campusSigner:'Officer A',sellerSigner:'Officer B'});
export function approveQuote(q,credit){
 requireCheck(q.creditAllowed&&credit.paid&&credit.finance&&credit.campus===q.campus&&credit.seller===q.seller&&
  credit.forContract===q.id&&!credit.used&&Number.isSafeInteger(q.total)&&Number.isSafeInteger(credit.cents)&&credit.cents>=0&&credit.cents===q.eligibleCredit&&q.total>=credit.cents,'Invalid or reused credit');
 credit.used=true;
 return Object.freeze({...q,credit:credit.cents,due:q.total-credit.cents})
}
export function sign(q,e){
 requireCheck(e.authorized&&e.independentChannel&&e.workInbox&&e.archived&&e.reviewed&&e.current&&
  ['campus','mock-hosted'].includes(e.route)&&(!e.campusOnly||e.route==='campus')&&
  e.revision===JSON.stringify(q)&&e.a===q.campusSigner&&e.b===q.sellerSigner,'Execution blocked');
 return Object.freeze({quote:q,ref:e.ref,executed:true,route:e.route})
}
export function blockers(contract,gates){
 const needs=['supplier','issuedPO','privacy','security','accessibility','partnerAdmin','program','reporting'];
 if(contract?.quote?.term==='prepay')needs.push('deposit');
 return [...(!contract?.executed?['signatures']:[]),...needs.filter(k=>gates[k]!==true)]
}
