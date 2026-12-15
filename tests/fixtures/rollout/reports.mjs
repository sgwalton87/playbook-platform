import {requireCheck} from './partnerships.mjs';
export const scope=Object.freeze({tenant:'Cypress',cohort:'pilot',award:'DEMO-01',revision:1,start:'2026-12-01',end:'2027-01-01',cutoff:'2027-01-03'});
export const steps=['Enrolled','Started','Completed','Next step'];
export function fixture(){
 const rows=[20,16,12,9].flatMap((n,stage)=>Array.from({length:n},(_,i)=>({
  tenant:'Cypress',cohort:'pilot',id:stage+'-'+i,learner:'seat-'+i,stage,day:'2026-12-12',received:'2026-12-13'
 })));
 const extra=(key,fields)=>({...rows[0],id:key,learner:'extra',...fields});
 return rows.concat(rows[0],extra('late',{received:'2027-01-04'}),extra('boundary',{day:scope.end}),extra('other',{tenant:'other'}))
}
export function snapshot(rows,s=scope){
 const counts=steps.map(()=>new Set()),seen=new Map(),exceptions=[];
 for(const row of rows){
  const {tenant,cohort,id,learner,stage,day,received}=row;
  if(tenant!==s.tenant||cohort!==s.cohort)continue;
  if(!learner||!id||!Number.isInteger(stage)||!counts[stage]||!day||!received){exceptions.push('Missing evidence');continue}
  if(day<s.start||day>=s.end||received>s.cutoff)continue;
  const key=JSON.stringify([learner,stage,day,received]);
  if(seen.has(id)&&seen.get(id)!==key)exceptions.push('Conflicting event');
  seen.set(id,key);counts[stage].add(learner)
 }
 for(let i=1;i<4;i++)for(const user of counts[i])if(!counts[0].has(user)||(i>=2&&!counts[1].has(user)))exceptions.push('Unmatched learner');
 const totals=counts.map(set=>set.size);
 if(!totals[0])exceptions.push('Missing roster');
 return Object.freeze({...s,totals:Object.freeze(totals),exceptions:Object.freeze(exceptions)})
}
export function exportRows(r,viewer,review){
 requireCheck(viewer.active&&viewer.tenant===r.tenant&&viewer.award===r.award&&viewer.revision===r.revision&&viewer.aggregate,'Access denied');
 requireCheck(!r.exceptions.length&&review.snapshot===r&&review.author&&review.reviewer&&review.reviewer!==review.author&&review.finance&&review.signer,'Release blocked');
 return r.totals.map((count,i)=>[r.award,r.revision,r.cutoff,steps[i],count,i>=2?r.totals[1]:null,i>=2&&r.totals[1]?100*count/r.totals[1]:null])
}
