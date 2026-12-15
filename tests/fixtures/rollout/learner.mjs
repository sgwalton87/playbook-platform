import {requireCheck} from './partnerships.mjs';
export function future({car=true,rentShock=false,rewind=false,income=330000}={}){
 if(!Number.isSafeInteger(income))return null;
 const rent=140000+(rentShock?50000:0),travel=car&&!rewind?45000:12000,debt=car?20000:8000;
 const remaining=income-rent-55000-30000-travel-debt;
 return {rent,travel,debt,remaining,available:Math.max(remaining,0)}
}
export function helpDesk(){
 const requests=new Map();
 function request(key,consent,staffed){
  requireCheck(consent,'Consent required');
  if(!staffed)return {action:'Ask your school counselor privately. No request sent.'};
  if(!requests.has(key))requests.set(key,{owner:'navigator',cohort:'Cypress',log:['queued'],active:true});
  return requests.get(key).log.at(-1)
 }
 function update(key,role,cohort,op){
  const r=requests.get(key);requireCheck(r?.active&&cohort===r.cohort,'No access');
  const prev=r.log.at(-1);
  if(op==='withdrawn'&&role==='learner'||op==='expired'&&role==='clock')r.active=false;
  else if(op==='accepted'&&role===r.owner&&prev==='queued')r.log.push(op);
  else if(op==='transfer'&&role==='supervisor'&&prev==='accepted'){r.owner='backup';r.log.push(op)}
  else if(op==='covered'&&role==='backup'&&prev==='transfer')r.log.push(op);
  else throw Error('Wrong assignment');
  if(!r.active)r.log.push(op)
 }
 return {request,update,summary:()=>({requests:requests.size,active:[...requests.values()].filter(r=>r.active).length})}
}
