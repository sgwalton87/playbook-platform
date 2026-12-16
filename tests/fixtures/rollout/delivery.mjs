import {requireCheck} from './partnerships.mjs';
import {exportRows,scope,snapshot} from './reports.mjs';
import {viewer,review} from './cases.mjs';

// Fictional attendance log. Each line represents a roster seat and its recorded activity.
// A missing field is unresolved. False means a confirmed absence of that event.
export const roster=[
 'finished + plan','finished + plan','finished + plan','finished + plan',
 'finished + plan','finished + plan','finished + plan','finished + plan','finished + plan',
 'finished','finished','finished','started','started','started','started',
 'absent','absent','absent','absent'
].map((status,i)=>Object.freeze({
 learner:'seat-'+i,attended:status!=='absent',started:status!=='absent',
 completed:status.startsWith('finished'),planned:status.endsWith('+ plan')
}));
export function activities(records){
 const seen=new Set();
 return records.flatMap(record=>{
  const {learner,attended,started,completed,planned}=record;
  requireCheck(learner&&!seen.has(learner),'Review roster identity');
  seen.add(learner);
  requireCheck([attended,started,completed,planned].every(value=>typeof value==='boolean'),'Missing evidence');
  requireCheck((!started||attended)&&(!(completed||planned)||started),'Review attendance');
  return [true,started,completed,planned].flatMap((present,stage)=>present?[{
   tenant:scope.tenant,cohort:scope.cohort,award:scope.award,learner,stage,id:stage+'-'+learner,
   day:'2026-12-12',received:'2026-12-13'
  }]:[]);
 })
}
export function delivery(){
 let revision=scope.revision,current=snapshot(activities(roster)),approval=review(current);
 const history=[];
 function record(action,reviewer){history.push(Object.freeze({revision,action,reviewer,at:new Date().toISOString()}))}
 record('Sample loaded',approval.reviewer);
 const target=roster.find(r=>r.started&&!r.completed);
 function revise(completed){
  requireCheck(completed===null||typeof completed==='boolean','Invalid correction');
  approval=null;current=null;revision++;record('Correction · release paused','analyst');
  if(completed!==null){
   const records=roster.map(row=>row===target?{...row,completed}:row);
   current=snapshot(activities(records),{...scope,revision});
  }
 }
 function attach(){
  revision++;approval=null;
  if(current)current=Object.freeze({...current,revision});
  record('Evidence changed','analyst')
 }
 function approve(){
  requireCheck(current&&!current.exceptions.length,'Missing evidence');
  requireCheck(!approval,'Already reviewed');approval=review(current);record('Approved',approval.reviewer);
 }
 function read(active){
  if(!active)return {status:'Access denied'};
  if(!current)return {status:'Missing evidence'};
  if(!approval)return {status:'Independent review required'};
  const rows=exportRows(current,{...viewer,revision},approval);
  return {status:'Reviewed sample',rows,stamp:history.at(-1)}
 }
 return {read,revise,approve,attach,log:()=>history.slice(),get revision(){return revision}}
}
