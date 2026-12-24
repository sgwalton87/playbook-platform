import {createHash} from 'node:crypto';
const unsigned=new Set(['provider_signature','provider_signature_date','customer_signature','customer_signature_date','payer_signature_or_acknowledgement','payer_date','customer_acceptance_person_and_date','release_approval_reference']);
const moneyKeys=['license_fee','implementation_fee','optional_services_fee','discounts_or_sponsorship','applicable_taxes','contract_total'];
function requireThat(test){if(!test)throw new Error('Draft unavailable');}
const amount=n=>{requireThat(Number.isSafeInteger(n)&&n>=0);return n};
const usd=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const clean=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=2000&&!/[\u0000-\u001f\u007f{}]/.test(s);
const email=s=>clean(s)&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s);
export function renderDraft(q,template){
 requireThat(template&&template.state==='attorney_review'&&clean(template.version)&&typeof template.text==='string'&&template.text.length>100&&template.text.length<=100000&&
  /^[a-f0-9]{64}$/.test(template.digest)&&createHash('sha256').update(template.text,'utf8').digest('hex')===template.digest);
 const placeholders=[...template.text.matchAll(/\{\{([a-z_]+)\}\}/g)].map(m=>m[1]);
 requireThat(['quote_id','quote_version','contract_id','contract_version','customer_legal_name','customer_signer_name','provider_signer_name','payer_legal_name','contract_total'].every(k=>placeholders.includes(k)));
 const templateVersion=template.version;
 requireThat(q&&q.status==='approved'&&q.current===true&&q.currency==='USD'&&q.template_version===templateVersion&&q.template_digest===template.digest&&clean(q.quote_id)&&Number.isSafeInteger(q.quote_version)&&q.quote_version>0);
 requireThat(q.signer?.verified===true&&q.signer?.entity===q.customer_legal_name&&clean(q.signer.name)&&clean(q.signer.title)&&email(q.signer.email)&&clean(q.signer.authority_ref));
 requireThat(clean(q.payer?.legal_name)&&clean(q.payer?.contact)&&clean(q.payer?.authority_ref)&&q.payer?.verified===true&&q.payer?.contact!==q.signer.email);
 requireThat(q.provider_signer?.verified===true&&q.provider_signer?.entity==='Playbook Series Inc.'&&clean(q.provider_signer.name)&&clean(q.provider_signer.title)&&clean(q.provider_signer.authority_ref));
 requireThat(q.seller==='Playbook Series Inc.'&&clean(q.contract_id)&&Number.isSafeInteger(q.contract_version)&&q.contract_version>0);
 const license=amount(q.license_cents),implementation=amount(q.implementation_cents),services=amount(q.services_cents),credit=amount(q.discount_cents),tax=amount(q.tax_cents);
 const subtotal=license+implementation+services;requireThat(Number.isSafeInteger(subtotal)&&credit<=subtotal&&amount(q.total_cents)===subtotal-credit+tax&&Number.isSafeInteger(subtotal-credit+tax));
 const fields={...q.fields,provider_signer_name:q.provider_signer.name,provider_signer_title:q.provider_signer.title,customer_legal_name:q.customer_legal_name,customer_signer_name:q.signer.name,customer_signer_title:q.signer.title,customer_signer_name_and_role:q.signer.name+' — '+q.signer.title,payer_legal_name:q.payer.legal_name,payer_authorized_contact:q.payer.contact,billing_entity_and_payer:q.payer.legal_name+' — '+q.payer.contact,contract_id:q.contract_id,contract_version:String(q.contract_version),quote_id:q.quote_id,quote_version:String(q.quote_version)};
 moneyKeys.forEach((k,i)=>fields[k]=usd([license,implementation,services,credit,tax,q.total_cents][i]));
 const text='CONFIDENTIAL — DRAFT FOR COUNSEL REVIEW ONLY. NO SIGNATURE, SEND, INVOICE OR ACTIVATION.\n\n'+template.text.replace(/\{\{([a-z_]+)\}\}/g,(_,key)=>{
  if(unsigned.has(key))return '[NOT EXECUTED / NOT AUTHORIZED]';
  requireThat(clean(fields[key]));return fields[key]
 });
 requireThat(!text.includes('{{')&&!text.includes('}}'));
 const digest=createHash('sha256').update(text,'utf8').digest('hex');
 return {templateVersion,templateDigest:template.digest,quoteId:q.quote_id,quoteVersion:q.quote_version,contractId:q.contract_id,contractVersion:q.contract_version,document:text,digest,signer:{name:q.signer.name,title:q.signer.title,recipient:q.signer.email,authorityRef:q.signer.authority_ref},payer:{legalName:q.payer.legal_name,contact:q.payer.contact},state:'DRAFT_FOR_COUNSEL_REVIEW',sendAllowed:false,signAllowed:false,invoiceAllowed:false,activationAllowed:false};
}
export async function prepareDraft(input,command){
 requireThat(input&&Object.keys(input).length===2&&clean(input.quoteId)&&Number.isSafeInteger(input.quoteVersion)&&input.quoteVersion>0);
 const {quote:q,template}=await command('quote',{quote_id:input.quoteId,quote_version:input.quoteVersion});
 const draft=renderDraft(q,template);
 const saved=await command('prepare',{quote:q,document:draft.document,digest:draft.digest,template_version:template.version,template_digest:template.digest});
 requireThat(saved?.digest===draft.digest&&saved?.state==='draft_only');
 return {...draft,invitation:{id:saved.id,state:'draft_only',recipient:draft.signer.recipient,sendAllowed:false}};
}
