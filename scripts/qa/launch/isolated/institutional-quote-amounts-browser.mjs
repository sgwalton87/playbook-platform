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
test('actual intake and review client components in mobile Chromium, real disposable SQL and HTTP handlers',async()=>{
 const {build}=dependency('esbuild','T29_ESBUILD_MODULE');
 const {chromium,devices}=dependency('playwright','T29_PLAYWRIGHT_MODULE');
 const reactRoot=process.env.T29_REACT_MODULES||path.join(root,'node_modules');
 const db=new PGlite(),author='00000000-0000-0000-0000-000000000031',reviewer='00000000-0000-0000-0000-000000000032',cap='d'.repeat(64),rcap='e'.repeat(64);
 const template='SYNTHETIC ONLY. Contract {{contract_id}} v{{contract_version}} quote {{quote_id}} v{{quote_version}} {{customer_legal_name}} {{customer_signer_name}} {{provider_signer_name}} {{payer_legal_name}} {{contract_total}}.';
 let browser,server,user=author,saves=0;
 const su=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');user=id;};
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table public.profiles(id uuid primary key,role text,is_active boolean);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;");
  for(const m of ['20261224190000_institutional_contract_drafts.sql','20261224200000_institutional_quote_intake.sql','20261224210000_institutional_contract_pdf.sql','20261224220000_institutional_quote_review.sql'])await db.exec(await fs.readFile(path.join(root,'supabase/migrations',m),'utf8'));
  await db.query("insert into public.profiles values($1,'admin',true),($2,'founder',true)",[author,reviewer]);await db.query('insert into institutional_contracts.operators values($1),($2)',[author,reviewer]);
  await db.query("insert into institutional_contracts.gate(key_hash) values(sha256(convert_to($1,'UTF8')))",[cap]);await db.query("insert into institutional_contracts.quote_review_gate(key_hash) values(sha256(convert_to($1,'UTF8')))",[rcap]);
  await db.query('insert into institutional_contracts.quote_reviewers values($1)',[reviewer]);await db.query('insert into institutional_contracts.templates(version,body,digest) values($1,$2,$3)',['fixture-v1',template,createHash('sha256').update(template).digest('hex')]);
  await su(author);
  const env={INSTITUTIONAL_CONTRACT_DRAFTS:'enabled',INSTITUTIONAL_CONTRACT_DRAFTS_KEY:cap,INSTITUTIONAL_QUOTE_REVIEW:'enabled',INSTITUTIONAL_QUOTE_REVIEW_KEY:rcap};
  const opts={env,privateResponse:(body,init)=>Response.json(body,{...init,headers:{'cache-control':'private, no-store'}}),getClient:async()=>({auth:{getUser:async()=>({data:{user:{id:user}},error:null})},rpc:async(name,args)=>{const vs=name==='institutional_quote_review_command'?[args.capability,args.review_capability,args.op,args.p]:[args.capability,args.op,args.p];try{return {data:(await db.query('select public.'+name+'('+vs.map((_,i)=>'$'+(i+1)).join(',')+') result',vs)).rows[0].result,error:null}}catch(e){return {data:null,error:e}}}})};
  const intake=makeQuotePost(opts),review=makeQuoteReviewPost(opts);
  const bundle=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import QuoteRegister from './app/admin/institutional-contracts/quotes/QuoteRegister';import QuoteReview from './app/admin/institutional-contracts/quotes/review/QuoteReview';createRoot(document.getElementById('root')).render(location.pathname.endsWith('/review')?<QuoteReview/>:<QuoteRegister/>);`,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},nodePaths:[reactRoot],plugins:[{name:'fixture-ui-shell',setup(b){b.onResolve({filter:/^@\/components\/ui$/},()=>({path:'shell',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`import React from 'react';export const PlaybookPage=({children})=><main>{children}</main>;export const PlaybookCard=({title,children})=><section><h2>{title}</h2>{children}</section>;export const PlaybookHero=({title,subtitle})=><header><h1>{title}</h1><p>{subtitle}</p></header>;`,loader:'jsx',resolveDir:root}));b.onResolve({filter:/^@\//},({path:p})=>({path:path.join(root,p.slice(2))}));}}]});
  const js=bundle.outputFiles[0].text;
  server=http.createServer(async(req,res)=>{try{
   if(req.url==='/bundle.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end(js);return;}
   if(req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/bundle.js"></script>');return;}
   const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks).toString();
   if(JSON.parse(body).action==='save')saves++;
   const r=await (req.url.endsWith('/review')?review:intake)(new Request('http://127.0.0.1:'+server.address().port+req.url,{method:'POST',headers:req.headers,body}));
   res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(500);res.end('Fixture failure');console.error(e)}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/admin/institutional-contracts/quotes';
  browser=await chromium.launch({headless:true,executablePath:process.env.T29_CHROMIUM||undefined,args:['--no-sandbox']});
  const context=await browser.newContext({...devices['iPhone 13'],defaultBrowserType:'chromium'}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
  const fill=async(label,value)=>page.getByLabel(label,{exact:true}).fill(value);
  const open=async()=>{await fill('Quote ID','fictional-quote');await page.getByRole('button',{name:'Load draft'}).click();await page.getByRole('heading',{name:/Draft revision/}).waitFor();};
  await open();
  const fields={'Internal template version':'fixture-v1','Institution legal name':'Fictional organization','Proposed institution signer':'Fictional signer','Proposed signer title':'Officer','Proposed signer email':'signer@example.invalid','Institution authority review reference':'ref-a','Proposed provider signer':'Fictional provider','Proposed provider signer title':'Officer','Provider authority review reference':'ref-b','Proposed payer legal name':'Fictional payer','Separate proposed payer email':'payer@example.invalid','Payer authority review reference':'ref-c','License (USD)':'50000','Implementation (USD)':'7500.25','Services (USD)':'0','Discount (USD)':'5000.10','Tax (USD)':'125.05'};
  for(const [label,value] of Object.entries(fields))await fill(label,value);
  const save=page.getByRole('button',{name:'Save new draft revision'});
  await page.getByText('$52,625.20',{exact:true}).waitFor();
  await fill('Tax (USD)','125.051');assert.equal(await save.isDisabled(),true);assert.equal(saves,0);
  await fill('Tax (USD)','100000000.001');assert.equal(await page.getByLabel('Tax (USD)',{exact:true}).inputValue(),'100000000.001');assert.equal(await save.isDisabled(),true);assert.equal(saves,0);
  await fill('Tax (USD)','125.05');await save.click();await page.getByText('Saved revision 1. Not approved; no agreement or invitation created.',{exact:true}).waitFor();
  await page.getByText('Saved draft total: $52,625.20',{exact:true}).waitFor();
  await fill('License (USD)','60000');
  // Browser lifecycle event emulates app-switch visibility change without a real iPhone.
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText(/Private draft cleared when you left this screen/).waitFor();assert.equal(await page.getByLabel('Quote ID',{exact:true}).inputValue(),'');assert.equal(await page.getByRole('heading',{name:/Draft revision/}).count(),0);
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  await open();assert.equal(await page.getByLabel('License (USD)',{exact:true}).inputValue(),'50000.00');await page.getByText('Saved draft total: $52,625.20',{exact:true}).waitFor();assert.equal(saves,1);
  await page.goto(base+'/review');await fill('Exact quote ID','fictional-quote');await page.getByRole('button',{name:'Load my exact draft'}).click();await page.getByText('Exact total: $52,625.20',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Request independent review of this exact draft'}).click();await page.getByText(/Review requested. No quote approval/).waitFor();
  await su(reviewer);await page.getByRole('button',{name:'Load pending review queue'}).click();await page.getByRole('button',{name:'Inspect fictional-quote revision 1 — $52,625.20'}).click();await page.getByText('Exact total: $52,625.20',{exact:true}).waitFor();await page.getByText(/Separate verified authority evidence/).waitFor();assert.equal(await page.getByRole('button',{name:/Approve exact revision/}).count(),0);
  await db.exec('reset role');const rows=(await db.query("select snapshot,approved,current_revision from institutional_contracts.quotes where quote_id='fictional-quote'")).rows;assert.equal(rows.length,1);assert.equal(rows[0].snapshot.total_cents,5262520);assert.equal(rows[0].snapshot.intake.licenseCents,5000000);assert.equal(rows[0].approved,false);assert.equal(rows[0].current_revision,false);assert.deepEqual(errors,[]);
  console.log('Mobile component + real SQL quote fixture: $52,625.20 before save, saved, reloaded, independent queue; visibility clear + no browser storage; no approval.');
 }finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));await db.close();}
});
