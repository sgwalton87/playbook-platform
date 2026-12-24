import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {makeDraftPdfPost} from '../../../../lib/institutional-contracts/pdf-handler.mjs';
import {renderContractDraftPdf} from '../../../../lib/institutional-contracts/pdf.mjs';
import {prepareDraft} from '../../../../lib/institutional-contracts/draft.mjs';
const operator='00000000-0000-0000-0000-000000000021',other='00000000-0000-0000-0000-000000000022';
const capability='c'.repeat(64);
const lines=Array.from({length:80},(_,i)=>'MARKER'+String(i+1).padStart(3,'0')+' Synthetic example line. The quick example sentence repeats for pagination, with Café and an em dash — visible. End of this fictional paragraph.');
const templateText='SYNTHETIC TEST ONLY. Reference {{contract_id}} rev {{contract_version}}. Quote {{quote_id}} {{quote_version}}. Institution {{customer_legal_name}}, signer {{customer_signer_name}}, provider {{provider_signer_name}}, payer {{payer_legal_name}}, amount {{contract_total}}, unsigned {{customer_signature}}.\n'+lines.join('\n');
const template={version:'fixture-pdf',text:templateText,digest:createHash('sha256').update(templateText).digest('hex'),state:'attorney_review'};
const quote={status:'approved',current:true,currency:'USD',template_version:template.version,template_digest:template.digest,quote_id:'FIXTURE-PDF',quote_version:1,contract_id:'DRAFT-PDF',contract_version:1,seller:'Playbook Series Inc.',customer_legal_name:'Fictional college',provider_signer:{verified:true,entity:'Playbook Series Inc.',name:'Provider Officer',title:'Executive',authority_ref:'sample'},signer:{verified:true,entity:'Fictional college',name:'Signer A',title:'Officer',email:'signer@example.invalid',authority_ref:'sample'},payer:{verified:true,legal_name:'Fictional payer',contact:'payer@example.invalid',authority_ref:'sample'},license_cents:123,implementation_cents:4,services_cents:3,discount_cents:2,tax_cents:1,total_cents:129,fields:{}};
test('private persisted-draft PDF: real SQL + handler and rendered multipage bytes',async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table public.profiles(id uuid primary key,role text,is_active boolean);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;");
 for(const m of ['20261224190000_institutional_contract_drafts.sql','20261224200000_institutional_quote_intake.sql','20261224210000_institutional_contract_pdf.sql'])await db.exec(await readFile(new URL('../../../../supabase/migrations/'+m,import.meta.url),'utf8'));
 await db.query("insert into public.profiles values($1,'admin',true),($2,'admin',true)",[operator,other]);await db.query('insert into institutional_contracts.operators values($1)',[operator]);
 await db.query("insert into institutional_contracts.gate(key_hash) values(sha256(convert_to($1,'UTF8')))",[capability]);
 await db.query('insert into institutional_contracts.templates(version,body,digest) values($1,$2,$3)',[template.version,template.text,template.digest]);await db.query('insert into institutional_contracts.quotes values($1,1,$2,true,true)',[quote.quote_id,quote]);
 const setUser=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated')};
 await setUser(operator);
 const draft=await prepareDraft({quoteId:quote.quote_id,quoteVersion:1},async(op,p)=>(await db.query('select public.institutional_contract_draft_command($1,$2,$3) result',[capability,op,p])).rows[0].result);
 const input={quoteId:draft.quoteId,quoteVersion:draft.quoteVersion,draftId:draft.invitation.id,digest:draft.digest};
 const req=(p=input,origin='https://fixture.invalid')=>new Request('https://fixture.invalid/api/institutional-contracts/pdf',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(p)});
 const env={INSTITUTIONAL_CONTRACT_DRAFTS:'enabled',INSTITUTIONAL_CONTRACT_DRAFTS_KEY:capability};
 const privateResponse=(body,init)=>Response.json(body,{...init,headers:{'cache-control':'private, no-store'}});
 let revokeAfterFirst=false,reads=0;
 const getClient=async()=>({auth:{getUser:async()=>({data:{user:{id:operator}},error:null})},rpc:async(name,{capability,p})=>{assert.equal(name,'institutional_contract_pdf_command');const data=(await db.query('select public.institutional_contract_pdf_command($1,$2) result',[capability,p])).rows[0].result;reads++;
  if(revokeAfterFirst){revokeAfterFirst=false;await db.exec('reset role');await db.exec("update public.profiles set is_active=false where id='"+operator+"'");await setUser(operator)}
  return {data,error:null}
 }});
 const post=makeDraftPdfPost({getClient,privateResponse,env});
 await setUser(other);assert.equal((await post(req())).status,403);
 await setUser(operator);assert.equal((await makeDraftPdfPost({getClient,privateResponse,env:{}})(req())).status,403);
 for(const bad of [{...input,document:'injected'},{...input,quoteVersion:2},{...input,digest:'a'.repeat(64)},{...input,draftId:other}])assert.equal((await post(req(bad))).status,403);
 assert.equal((await post(req(input,'https://other.invalid'))).status,403);
 reads=0;const response=await post(req());assert.equal(response.status,200);assert.equal(reads,2);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('content-type'),'application/pdf');
 assert.equal(response.headers.get('content-disposition'),'attachment; filename="institutional-draft.pdf"');
 const buffer=Buffer.from(await response.arrayBuffer());assert.equal(buffer.subarray(0,5).toString(),'%PDF-');
 const extract=spawnSync('pdftotext',['-','-'],{input:buffer,encoding:'utf8'});
 assert.equal(extract.status,0,extract.stderr);const output=extract.stdout;
 const pages=output.split('\f').filter(p=>p.trim().length>0);assert.ok(pages.length>=3);
 for(const page of pages)assert.match(page,/DRAFT FOR COUNSEL REVIEW \/ NOT EXECUTED/);
 let previous=-1;for(let i=1;i<=80;i++){const marker='MARKER'+String(i).padStart(3,'0');assert.equal(output.split(marker).length-1,1,marker);const offset=output.indexOf(marker);assert.ok(offset>previous);previous=offset;}
 const normalized=output.replace(/\s+/g," ");
 for(const line of lines)assert.ok(normalized.includes(line.replace(/\s+/g," ")), "Complete extracted line missing");
 console.log("Synthetic PDF pages:",pages.length,"ordered line markers:",lines.length,"bytes:",buffer.length);
 await assert.rejects(()=>renderContractDraftPdf({...draft,document:draft.document+" unsupported ☃"}));
 assert.match(output,/Café/);assert.match(output,/em dash — visible/);assert.match(output,/NOT EXECUTED/);
 revokeAfterFirst=true;assert.equal((await post(req())).status,403);
 await db.exec('reset role');await db.exec("update public.profiles set is_active=true where id='"+operator+"'; update institutional_contracts.quotes set current_revision=false");
 await setUser(operator);assert.equal((await post(req())).status,403);
 await db.exec('reset role');await db.exec("update institutional_contracts.quotes set current_revision=true; update institutional_contracts.drafts set document=document||' altered'");
 await setUser(operator);assert.equal((await post(req())).status,403);
 }finally{await db.close()}
});
