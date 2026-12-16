// Trusted inputs only. Use dated ledger entries and service records, never proposed amounts.
import {renderTemplate} from './render-template.mjs';
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
const requireValid=(valid,message)=>{if(!valid)throw Error(message)};
const validDate=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function statement({contact,entries,year,asOf}){
 requireValid(validDate(asOf)&&Number.isInteger(year)&&asOf>=year+'-12-30','Before year-end run');
 requireValid(contact?.authorized===true&&contact.scope==='billing'&&contact.id&&contact.payer&&contact.tenant&&contact.name,'Billing authorization required');
 const through=asOf.slice(0,4)===String(year)?asOf:year+'-12-31';
 const seen=new Set(),services=[],payments=[];
 let paid=0,refunds=0;
 for(const e of entries.filter(e=>e.tenant===contact.tenant&&e.payer===contact.payer).sort((a,b)=>String(a.day).localeCompare(String(b.day))||String(a.id).localeCompare(String(b.id)))){
  requireValid(validDate(e.day),'Review service or payment date');
  if(e.day<year+'-01-01'||e.day>through)continue;
  requireValid(e.id&&!seen.has(e.id)&&typeof e.title==='string'&&e.title.trim(),'Missing or duplicate entry');
  seen.add(e.id);
  if(e.kind==='workshop'){
   requireValid(e.confirmed===true,'Unconfirmed participation');
   services.push(e.day+'   /   '+e.title)
  }else{
   requireValid(['payment','refund'].includes(e.kind)&&e.reconciled===true&&e.currency==='USD'&&Number.isSafeInteger(e.cents)&&e.cents>0,'Review ledger');
   if(e.kind==='payment')paid+=e.cents;else refunds+=e.cents;
   requireValid(Number.isSafeInteger(paid)&&Number.isSafeInteger(refunds),'Review totals');
   payments.push(e.day+'   /   '+e.title+'   /   '+e.kind+'   '+money(e.cents))
  }
 }
 if(!seen.size)return null;
 const net=money(paid-refunds);
 const period=through===year+'-12-31'?String(year):year+' through December 30';
 const sections=[
  {title:contact.name,lines:[year+'-01-01 through '+through+'   /   USD','Gross payments   '+money(paid)+'   /   Refunds   '+money(refunds),'Net paid   '+net]},
  {title:'Participation   /   '+services.length+' workshops',lines:services.length?services:['No completed workshops in this period.']},
  {title:'Reconciled transactions',lines:payments.length?payments:['No reconciled payments in this period.']},
  {title:'For your records',lines:['Service dates and payment dates are listed separately. Please report discrepancies to Playbook Series Inc. This statement does not establish tax deductibility.']}
 ];
 return {sections,period,net,through,year}
}
export function composeStatement(record,revision){
 return renderTemplate(revision===1?'statement.annual':'statement.corrected',record)
}
