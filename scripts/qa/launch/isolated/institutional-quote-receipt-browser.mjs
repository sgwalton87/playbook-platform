import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {makeQuotePost} from '../../../../lib/institutional-contracts/quote-intake.mjs';
import {makeQuoteReviewPost} from '../../../../lib/institutional-contracts/quote-review.mjs';
const require=createRequire(import.meta.url);
const dependency=(name,env)=>require(process.env[env]||name);
const root=fileURLToPath(new URL('../../../../',import.meta.url));
test('interrupted decisions and original reviewer receipt readback in mobile Chromium, real disposable SQL and HTTP handlers',async()=>{
 const {build}=dependency('esbuild','T29_ESBUILD_MODULE');
 const {chromium,devices}=dependency('playwright','T29_PLAYWRIGHT_MODULE');
 const reactRoot=process.env.T29_REACT_MODULES||path.join(root,'node_modules');
 const db=new PGlite(),author='00000000-0000-0000-0000-000000000031',reviewer='00000000-0000-0000-0000-000000000032',verifier='00000000-0000-0000-0000-000000000033',other='00000000-0000-0000-0000-000000000034',cap='d'.repeat(64),rcap='e'.repeat(64);
 const template='SYNTHETIC ONLY. Contract {{contract_id}} v{{contract_version}} quote {{quote_id}} v{{quote_version}} {{customer_legal_name}} {{customer_signer_name}} {{provider_signer_name}} {{payer_legal_name}} {{contract_total}}.';
 let browser,server,user=author,decisions=0,delay=null;
 const su=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');user=id;};
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table public.profiles(id uuid primary key,role text,is_active boolean);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;");
  for(const m of ['20261224190000_institutional_contract_drafts.sql','20261224200000_institutional_quote_intake.sql','20261224210000_institutional_contract_pdf.sql','20261224220000_institutional_quote_review.sql','20261225205000_institutional_quote_decision_receipt.sql'])await db.exec(await fs.readFile(path.join(root,'supabase/migrations',m),'utf8'));
  await db.query("insert into public.profiles values($1,'admin',true),($2,'founder',true),($3,'admin',true),($4,'admin',true)",[author,reviewer,verifier,other]);await db.query('insert into institutional_contracts.operators values($1),($2),($3),($4)',[author,reviewer,verifier,other]);
  await db.query("insert into institutional_contracts.gate(key_hash) values(sha256(convert_to($1,'UTF8')))",[cap]);await db.query("insert into institutional_contracts.quote_review_gate(key_hash) values(sha256(convert_to($1,'UTF8')))",[rcap]);
  await db.query('insert into institutional_contracts.quote_reviewers values($1),($2),($3)',[reviewer,other,author]);await db.query('insert into institutional_contracts.quote_authority_verifiers values($1)',[verifier]);await db.query('insert into institutional_contracts.templates(version,body,digest) values($1,$2,$3)',['fixture-v1',template,createHash('sha256').update(template).digest('hex')]);
  await su(author);
  const env={INSTITUTIONAL_CONTRACT_DRAFTS:'enabled',INSTITUTIONAL_CONTRACT_DRAFTS_KEY:cap,INSTITUTIONAL_QUOTE_REVIEW:'enabled',INSTITUTIONAL_QUOTE_REVIEW_KEY:rcap};
  const opts={env,privateResponse:(body,init)=>Response.json(body,{...init,headers:{'cache-control':'private, no-store'}}),getClient:async()=>({auth:{getUser:async()=>({data:{user:{id:user}},error:null})},rpc:async(name,args)=>{const vs=['institutional_quote_review_command','institutional_quote_decision_receipt'].includes(name)?[args.capability,args.review_capability,args.op,args.p]:[args.capability,args.op,args.p];try{return {data:(await db.query('select public.'+name+'('+vs.map((_,i)=>'$'+(i+1)).join(',')+') result',vs)).rows[0].result,error:null}}catch(e){return {data:null,error:e}}}})};
  const intake=makeQuotePost(opts),review=makeQuoteReviewPost(opts);
  const cmd=(handler,p,endpoint)=>handler(new Request('https://fixture.invalid/api/institutional-contracts/quotes'+endpoint,{method:'POST',headers:{origin:'https://fixture.invalid','content-type':'application/json'},body:JSON.stringify(p)}));
  const call=p=>cmd(review,p,'/review'),save=p=>cmd(intake,p,'');
  const json=async pending=>{const r=await pending;assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');return r.json()};
  const draft={templateVersion:'fixture-v1',customer:'Fictional org',customerSignerName:'Fictional signer',customerSignerTitle:'Officer',customerSignerEmail:'signer@example.invalid',customerSignerReviewRef:'manual-claim-a',providerSignerName:'Fictional provider',providerSignerTitle:'Officer',providerSignerReviewRef:'manual-claim-b',payerLegalName:'Fictional payer',payerContact:'payer@example.invalid',payerReviewRef:'manual-claim-c',currency:'USD',licenseCents:50000,implementationCents:22,servicesCents:3,discountCents:4,taxCents:1};
  const fixture=async id=>{
   await su(author);await json(save({action:'save',quoteId:id,expectedVersion:0,draft}));
   const d=await json(call({action:'draft',quoteId:id,quoteVersion:1}));
   const rq=await json(call({action:'request',quoteId:id,quoteVersion:1,draftDigest:d.draftDigest}));
   await db.exec('reset role');
   await db.query("insert into institutional_contracts.quote_authorities(quote_id,quote_version,draft_digest,verifier_id,verified_at,expires_at,private_evidence_ref,customer_authority_ref,provider_authority_ref,payer_authority_ref,contract_id,contract_version,fields) values($1,1,$2,$3,clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 day','synthetic-reviewed-file','synthetic-customer','synthetic-provider','synthetic-payer',$4,1,'{}')",[id,d.draftDigest,verifier,'c-'+id]);
   await su(reviewer);return rq;
  };
  const lookup=(id,version=1)=>call({action:'receipt',quoteId:id,quoteVersion:version});
  const bundle=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import QuoteRegister from './app/admin/institutional-contracts/quotes/QuoteRegister';import QuoteReview from './app/admin/institutional-contracts/quotes/review/QuoteReview';createRoot(document.getElementById('root')).render(location.pathname.endsWith('/review')?<QuoteReview/>:<QuoteRegister/>);`,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},nodePaths:[reactRoot],plugins:[{name:'fixture-ui-shell',setup(b){b.onResolve({filter:/^@\/components\/ui$/},()=>({path:'shell',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`import React from 'react';export const PlaybookPage=({children})=><main>{children}</main>;export const PlaybookCard=({title,children})=><section><h2>{title}</h2>{children}</section>;export const PlaybookHero=({title,subtitle})=><header><h1>{title}</h1><p>{subtitle}</p></header>;`,loader:'jsx',resolveDir:root}));b.onResolve({filter:/^@\//},({path:p})=>({path:path.join(root,p.slice(2))}));}}]});
  const js=bundle.outputFiles[0].text;
  server=http.createServer(async(req,res)=>{try{
   if(req.url==='/bundle.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end(js);return;}
   if(req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/bundle.js"></script>');return;}
   const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks).toString();
   const action=JSON.parse(body).action,isDecision=['approve','return'].includes(action);
   if(isDecision)decisions++;
   const r=isDecision&&delay?.commit===false?new Response('synthetic interrupted before commit',{status:503}):await (req.url.endsWith('/review')?review:intake)(new Request('http://127.0.0.1:'+server.address().port+req.url,{method:'POST',headers:req.headers,body}));
   if(isDecision&&delay){const gate=delay;gate.arrived();await gate.release;}
   res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500);res.end('Fixture failure');console.error(e)}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/admin/institutional-contracts/quotes';
  browser=await chromium.launch({headless:true,executablePath:process.env.T29_CHROMIUM||undefined,args:['--no-sandbox']});
  const context=await browser.newContext({...devices['iPhone 13'],defaultBrowserType:'chromium'}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/review');
  const fill=async(label,value)=>page.getByLabel(label,{exact:true}).fill(value);
  const button=name=>page.getByRole('button',{name,exact:true});
  const statuses=['approved_for_draft','returned_for_revision','receipt_unavailable'];
  const receipts=[];
  for(const [i,id] of ['interrupted-approve','interrupted-return','interrupted-no-commit'].entries()){
   const rq=await fixture(id);
   await button('Load pending review queue').click();
   await page.getByRole('button',{name:new RegExp('Inspect '+id+' revision 1')}).click();
   await page.getByText('Exact prepared approval snapshot',{exact:true}).waitFor();
   const before=decisions;
   let arrived,release;const committed=new Promise(r=>arrived=r),response=new Promise(r=>release=r);
   delay={commit:i!==2,arrived,release:response,unblock:release};
   if(i===1)await button('Return for revision').click();
   else {await page.getByRole('checkbox').check();await button('Approve exact revision for counsel draft only').click()}
   await Promise.race([committed,new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error("Timed out waiting for the decision handler")),10000);t.unref()})]); // HTTP handler completed the SQL write (or deliberately did not call it); response held.
   const observed=await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));return document.hidden});
   assert.equal(observed,true);
   await page.getByText(/A decision may have been recorded before the interruption/).waitFor();
   assert.equal(await page.getByRole('heading',{name:/Exact quote interrupted-/}).count(),0);
   assert.equal(await page.getByLabel('Receipt quote ID',{exact:true}).inputValue(),'');
   assert.equal(await page.getByLabel('Exact quote ID',{exact:true}).inputValue(),'');
   assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))});
   const received=page.waitForResponse(r=>r.url().endsWith('/review')&&r.request().postDataJSON().action===(i===1?'return':'approve'));
   release();await received;delay=null;
   assert.equal(decisions,before+1);
   // Old delayed response cannot overwrite generic uncertainty or repopulate cleared private data.
   await page.getByText(/A decision may have been recorded before the interruption/).waitFor();
   await fill('Receipt quote ID',id);await fill('Receipt revision','1');await button('Retrieve my decision receipt').click();
   const result=await json(lookup(id));
   assert.equal(result.status,i===2?'receipt_unavailable':'receipt_recorded');
   for(const k of ['sendAllowed','signAllowed','invoiceAllowed','activationAllowed'])assert.equal(result[k],false);
   assert.equal(decisions,before+1);
   if(i===2){await page.getByText(/No matching decision receipt is available to you/).waitFor();assert.equal(await page.getByRole('region',{name:'Historical decision receipt'}).count(),0)}
   else{
    assert.equal(result.decision,statuses[i]);assert.equal(result.requestId,rq.requestId);assert.equal(result.quoteId,id);assert.equal(result.quoteVersion,1);assert.equal(result.draftDigest,rq.draftDigest);assert.ok(Number.isFinite(Date.parse(result.decidedAt)));
    assert.deepEqual(Object.keys(result).sort(),['status','decision','quoteId','quoteVersion','requestId','draftDigest','decidedAt','sendAllowed','signAllowed','invoiceAllowed','activationAllowed'].sort());
    await page.getByText(i===0?'Recorded: approved for internal counsel draft only':'Recorded: returned for revision',{exact:true}).waitFor();await page.getByText('Quote '+id+' revision 1',{exact:true}).waitFor();
    await page.getByText(/Historical record only. No current authority/).waitFor();
   }
   receipts.push(result);
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   assert.equal(await page.getByLabel('Receipt quote ID',{exact:true}).inputValue(),'');
   assert.equal(await page.getByText(/Recorded: approved for internal counsel draft only|Recorded: returned for revision/).count(),0);
  }
  // Exact readbacks are stable, even after return supersession, and never mutate the decision.
  await su(author);assert.equal((await json(lookup('interrupted-approve'))).status,'receipt_unavailable');
  await json(save({action:'save',quoteId:'interrupted-return',expectedVersion:1,draft}));
  await su(reviewer);assert.deepEqual(await json(lookup('interrupted-return')),receipts[1]);
  assert.equal((await json(lookup('interrupted-return',2))).status,'receipt_unavailable');
  assert.equal((await json(lookup('unknown-fictional-quote'))).status,'receipt_unavailable');
  await su(other);assert.equal((await json(lookup('interrupted-approve'))).status,'receipt_unavailable');
  await su(verifier);assert.equal((await lookup('interrupted-approve')).status,403);
  await su(reviewer);assert.equal((await call({action:'receipt',quoteId:'interrupted-approve',quoteVersion:1,reviewerId:other})).status,403);
  assert.equal((await call({action:'receipt',quoteId:'interrupted-approve',quoteVersion:0})).status,403);
  const bad=makeQuoteReviewPost({...opts,env:{...env,INSTITUTIONAL_QUOTE_REVIEW_KEY:'f'.repeat(64)}});assert.equal((await cmd(bad,{action:'receipt',quoteId:'interrupted-approve',quoteVersion:1},'/review')).status,403);
  await db.exec('reset role');await db.query("update public.profiles set is_active=false where id=$1",[reviewer]);await su(reviewer);assert.equal((await lookup('interrupted-approve')).status,403);
  await db.exec('reset role');await db.query("update public.profiles set is_active=true where id=$1",[reviewer]);await db.query('delete from institutional_contracts.quote_reviewers where user_id=$1',[reviewer]);await su(reviewer);assert.equal((await lookup('interrupted-approve')).status,403);
  await db.exec('reset role');await db.query('insert into institutional_contracts.quote_reviewers values($1)',[reviewer]);await db.query('delete from institutional_contracts.operators where user_id=$1',[reviewer]);await su(reviewer);assert.equal((await lookup('interrupted-approve')).status,403);
  await db.exec('reset role');await db.query('insert into institutional_contracts.operators values($1)',[reviewer]);await su(reviewer);
  await assert.rejects(()=>db.query('select * from institutional_contracts.quote_review_decisions'));
  assert.deepEqual(await json(lookup('interrupted-approve')),receipts[0]);
  await db.exec('reset role');assert.equal((await db.query("select count(*)::int n from institutional_contracts.quote_review_decisions")).rows[0].n,2);
  assert.equal((await db.query("select count(*)::int n from institutional_contracts.quotes where approved and current_revision")).rows[0].n,1);
  assert.equal(decisions,3);assert.deepEqual(errors,[]);
  const grants=(await db.query("select has_function_privilege('anon','public.institutional_quote_decision_receipt(text,text,text,jsonb)','EXECUTE') anon,has_function_privilege('authenticated','public.institutional_quote_decision_receipt(text,text,text,jsonb)','EXECUTE') authed")).rows[0];
  assert.deepEqual(grants,{anon:false,authed:true});
  assert.equal((await db.query("select provolatile,prosecdef,proconfig from pg_proc where oid='public.institutional_quote_decision_receipt(text,text,text,jsonb)'::regprocedure")).rows[0].provolatile,'s');
  await su(reviewer);
  const direct=(p,op='receipt',key=rcap)=>db.query('select public.institutional_quote_decision_receipt($1,$2,$3,$4)',[cap,key,op,p]);
  for(const p of [{quote_id:1,quote_version:1},{quote_id:'interrupted-approve',quote_version:'1'},{quote_id:'interrupted-approve',quote_version:1,force:true},{quote_id:'interrupted-approve',quote_version:2147483648},null])await assert.rejects(()=>direct(p),e=>e.code==='42501');
  await assert.rejects(()=>direct({quote_id:'interrupted-approve',quote_version:1},'approve'),e=>e.code==='42501');
  await assert.rejects(()=>direct({quote_id:'interrupted-approve',quote_version:1},'receipt',cap),e=>e.code==='42501');
  await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub','',false)");await db.exec('set role authenticated');await assert.rejects(()=>direct({quote_id:'interrupted-approve',quote_version:1}),e=>e.code==='42501');
  console.log('Interrupted review: commit approve, commit return, no-commit; one mutation attempt each; original reviewer exact receipt, no-commit unavailable, wrong reviewer and author no receipt, verifier/revoked/inactive denied, no private browser storage.');
 }finally{delay?.unblock();if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));await db.close();}
});
