// Run from repo root. Uses the real routes, register component and SQL with isolated identities.
// The browser never contacts the public origin. No provider credentials are read.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {origin} from '../../../lib/workshop-finance/mail.mjs';

const out=process.argv[2];mkdirSync(out,{recursive:true});
const user='22000000-0000-4000-9000-000000000007';
const db=new PGlite(),mail=[];
const originalFetch=globalThis.fetch;
const browser=await chromium.launch({args:['--run-all-compositor-stages-before-draw','--disable-threaded-scrolling'],executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
 create table profiles(id uuid primary key,role text,is_active boolean);
 insert into profiles values ('${user}','admin',true);`);
 await db.exec(readFileSync('supabase/migrations/20261215120000_workshop_finance.sql','utf8'));
 const key='b'.repeat(64);
 await db.exec(`insert into workshop_finance.gate(key_hash) values(sha256(convert_to('${key}','UTF8')));
 insert into workshop_finance.operators values('${user}');set role authenticated;set test.actor='${user}'`);
 const env={WORKSHOP_FINANCE:'enabled',WORKSHOP_FINANCE_KEY:key,WORKSHOP_MAIL:'enabled',SMTP_USER:'test',SMTP_PASS:'test',SMTP_HOST:'example.invalid'};
 const plugin={name:'fixtures',setup(b){
  b.onResolve({filter:/^@vercel\/oidc$/},args=>({path:args.path,namespace:'identity'}));
  b.onLoad({filter:/.*/,namespace:'identity'},()=>({contents:'export const getVercelOidcTokenSync=()=>"fixture-identity"'}));
  b.onResolve({filter:/^(?:@\/lib\/(?:supabase\/server|email\/emailService)|@\/components\/experience\/ExperienceModeBanner)$/},args=>({path:args.path,namespace:'test'}));
  b.onResolve({filter:/^@\/components\/ui$/},()=>({path:join(process.cwd(),'components/ui/PlaybookPage.tsx')}));
  b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export default function Banner(){return null}; export const createServerSupabaseClient=()=>globalThis.testDb; export const sendPlaybookEmail=globalThis.testMail'}))
 }};
 globalThis.testMail=async x=>{mail.push(x);return {accepted:[x.to]}};
 globalThis.testDb={auth:{getUser:async()=>({data:{user:{id:user}}})},rpc:async(name,{capability,op,p})=>{
  assert.equal(name,'workshop_finance_command');
  const res=await db.query('select public.workshop_finance_command($1,$2,$3) r',[capability,op,JSON.stringify(p)]);
  return {data:res.rows[0].r}
 }};
 globalThis.rehearsalEnv=env;
 const options={bundle:true,write:false,plugins:[plugin],define:{'process.env':'globalThis.rehearsalEnv'}};
 const routes=await build({...options,platform:'node',format:'esm',stdin:{resolveDir:process.cwd(),contents:`export {GET} from './app/workshop-offer/route';export {POST} from './app/api/workshop-finance/route'`}});
 const {GET,POST}=await import('data:text/javascript;base64,'+Buffer.from(routes.outputFiles[0].contents).toString('base64'));
 const ui=await build({...options,outfile:'ui.js',define:{'process.env.NODE_ENV':'"production"'},jsx:'automatic',stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`import {createRoot} from 'react-dom/client';import Register from './app/admin/workshop-finance/Register';createRoot(document.querySelector('div')).render(<Register/>);`}});
 const js=ui.outputFiles.find(f=>f.path.endsWith('.js')).text,css=ui.outputFiles.find(f=>f.path.endsWith('.css')).text;
 const context=await browser.newContext({viewport:{width:1200,height:850}});
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin)return route.abort();
  if(url.pathname==='/admin/workshop-finance')return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:16px/1.5 system-ui;background:#eef3f7}*{box-sizing:border-box}'+css+'</style><aside style="text-align:center;background:#fff0cb;color:#552100;padding:.6rem;font-weight:700">Rehearsal only · Simulated BILL and email · No live transactions</aside><div></div><script>'+js+'</script>'});
  if(!['/api/workshop-finance','/workshop-offer'].includes(url.pathname))return route.abort();
  const result=url.pathname==='/workshop-offer'?GET():await POST(new Request(req.url(),{headers:req.headers(),method:'POST',body:req.postData()}));
  return route.fulfill({status:result.status,body:await result.text(),headers:Object.fromEntries(result.headers.entries())})
 });
 const staff=await context.newPage(),guest=await context.newPage();
 staff.on('dialog',d=>d.accept());
 staff.setDefaultTimeout(7000);guest.setDefaultTimeout(7000);
 await guest.setViewportSize({width:360,height:820});
 const click=async label=>staff.getByText(label,{exact:true}).click();
 const fill=async values=>{for(const [key,value] of Object.entries(values))await staff.locator('[name='+key+']').fill(value)};
 await staff.goto(origin+'/admin/workshop-finance');await click('Add a partner');
 await fill({name:'Cypress Family Center',email:'director@example.invalid'});
 await staff.locator('[name=confirmed]').check();await click('Add partner');
 await fill({body:'Confirm access to the community room.'});await click('Save internal note');
 await staff.getByText('Confirm access to the community room.').waitFor();
 await staff.reload();await staff.getByText('Confirm access to the community room.').waitFor();
 await click('Invite this partner');await fill({title:'Family Money Night',day:'2025-01-03',quantity:'2'});
 await staff.locator('[name=confirmed]:visible').check();await click('Send invitation');
 await staff.getByText('Email · invited · accepted').waitFor();
 const link=mail[0].text.match(/https:\/\/app\.playbookseriesinc\.org\/workshop-offer#[a-f0-9.-]+/)[0];
 await db.exec("set test.actor='';set role anon");
 await guest.goto(link);await guest.locator('input').fill('150.25');await guest.getByText('Total · $300.50').waitFor();
 assert(!(await guest.innerText('body')).includes('community room'));
 await guest.screenshot({path:join(out,'private-offer.png'),fullPage:true});
 await guest.locator('button').click();await guest.getByText(/Your offer is with Playbook/).waitFor();
 await guest.goto(link);await guest.reload();await guest.getByText(/already used/).waitFor();
 await db.exec(`set role authenticated;set test.actor='${user}'`);
 await click('Refresh register');await click('Approve');
 await fill({agreement:'Sample contract revision A',customer:'0cuExample',po:'Sample PO',issued:'2025-01-03',due:'2025-01-31'});
 await staff.getByRole('checkbox',{name:/I verified the signed scope/}).check();await click('Record signed terms');await click('Confirm completion');
 await staff.getByText('Email · completed · accepted').waitFor();
 await staff.reload();await staff.getByText('Email · approved · accepted').waitFor();
 assert.equal(mail.length,4);
 assert(!JSON.stringify(mail).match(/150\.25|300\.50|community room/));
 assert(await staff.getByText('Create unsent BILL invoice').isDisabled());
 await staff.screenshot({path:join(out,'register.png'),fullPage:true});
 await staff.setViewportSize({width:360,height:820});
 assert(await staff.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await staff.setViewportSize({width:360,height:await staff.evaluate(()=>document.documentElement.scrollHeight)});
 await staff.evaluate(()=>window.scrollTo(0,0));
 await staff.evaluate(async()=>{await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))});
 await staff.screenshot({path:join(out,'register-mobile.png'),fullPage:true,animations:'disabled'});
 const org='008Example';
 let created,paid=false,attempts=0,exchanges=0;
 globalThis.fetch=async(url,init)=>{
  if(url==='https://sts.googleapis.com/v1/token'){
   assert.equal(JSON.parse(init.body).subjectToken,'fixture-identity');
   exchanges++;
   return Response.json({token_type:'Bearer',access_token:'mock-google'});
  }
  for(const [name,value] of [['CLIENT_ID','fixture-id'],['CLIENT_SECRET','fixture-secret']]){
   const path='projects/123456789/secrets/BILL_PRODUCTION_'+name+'/versions/1';
   if(url==='https://secretmanager.googleapis.com/v1/'+path+':access'){
    assert.equal(init.headers.Authorization,'Bearer mock-google');
    return Response.json({name:path,payload:{data:Buffer.from(value).toString('base64')}});
   }
  }
  if(url==='https://auth.bill.com/authx/token'){
   assert.equal(init.body.get('client_id'),'fixture-id');
   assert.equal(init.body.get('client_secret'),'fixture-secret');
   return Response.json({token_type:'Bearer',access_token:'test'});
  }
  const root='https://gateway.prod.bill.com/connect/v3/';
  if(url===root+'organizations/'+org)return Response.json({name:'Playbook Series Inc.',id:org,archived:false});
  if(url===root+'invoices?max=1'&&init.method==='GET')return Response.json({results:[{memo:'private-invoice-detail'}]});
  if(url===root+'invoices'&&init.method==='POST'){
   attempts++;created=JSON.parse(init.body);
   assert.equal(created.processingOptions.sendEmail,false);
   return Response.json({id:'00eSample'},{status:201})
  }
  if(url===root+'invoices/00eSample'&&init.method==='GET')return Response.json({
   ...created,customerId:created.customer.id,id:'00eSample',recordStatus:'ACTIVE',archived:false,
   status:paid?'PARTIAL_PAYMENT':'OPEN',totalAmount:300.50,dueAmount:paid?150.50:300.50,scheduledAmount:paid?50:0,
   payments:paid?[{id:'0ipExample',status:'PAID',date:'2025-01-04',amount:100},{id:'0ipPending',status:'SCHEDULED',date:'2025-01-09',amount:50}]:[]});
  throw Error('Unexpected provider operation')
 };
 Object.assign(env,{BILL_ENVIRONMENT:'production',BILL_PRODUCTION_ORGANIZATION_ID:org,
  BILL_PRODUCTION_VERIFIED_ORG_AND_SCOPE:org,BILL_PRODUCTION_ACCESS:'Accounting data access',
  BILL_PRODUCTION_NO_ADDED_COST_CONFIRMED:'yes',BILL_PRODUCTION_USD_CONFIRMED:org,
  BILL_PRODUCTION_BANK_VERIFIED:org,BILL_PRODUCTION_CONNECTION_CHECK:'enabled',
  VERCEL_ENV:'production',BILL_PRODUCTION_CREDENTIAL_SOURCE:'google-secret-manager',
  BILL_PRODUCTION_GOOGLE_PROVIDER:'//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/fiction/providers/fixture',
  BILL_PRODUCTION_GOOGLE_PROJECT_NUMBER:'123456789',BILL_PRODUCTION_CLIENT_ID_VERSION:'1',BILL_PRODUCTION_CLIENT_SECRET_VERSION:'1'});
 await staff.setViewportSize({width:1200,height:850});
 await staff.reload();
 const probeRequest=()=>POST(new Request(origin+'/api/workshop-finance',{method:'POST',
  headers:{origin,'content-type':'application/json'},body:JSON.stringify({action:'check-bill'})}));
 await db.exec("set test.actor='';set role anon");
 assert.equal((await probeRequest()).status,403);
 await db.exec(`set role authenticated;set test.actor='${user}'`);
 env.BILL_PRODUCTION_BANK_VERIFIED='';
 assert.equal((await probeRequest()).status,403);
 env.BILL_PRODUCTION_BANK_VERIFIED=org;
 assert.equal(exchanges,0);
 const probe=staff.waitForResponse(res=>res.request().postDataJSON()?.action==='check-bill');
 await click('Check BILL connection');
 const report=await (await probe).json();
 assert.deepEqual(Object.keys(report).sort(),['checkedAt','environment','invoiceRead','organizationMatched']);
 assert.equal(report.environment,'production');
 await staff.getByText(/BILL confirmed Playbook Series Inc/).waitFor();
 assert.equal(attempts,0);assert.equal(exchanges,1);
 await staff.evaluate(()=>window.scrollTo(0,0));
 await staff.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
 await staff.screenshot({path:join(out,'simulated-connection.png'),animations:'disabled'});
 assert(await staff.getByText('Create unsent BILL invoice').isDisabled());
 Object.assign(env,{BILL_PRODUCTION_CONNECTION_CHECK:'',BILL_PRODUCTION_READBACK:'enabled',BILL_PRODUCTION_CREATE_INVOICES:'enabled'});
 assert.equal((await probeRequest()).status,403);
 await staff.reload();await click('Create unsent BILL invoice');
 await staff.getByText('Applied $0.00 · Balance $300.50').waitFor();
 paid=true;await click('Refresh from BILL');
 await staff.getByText('Applied $100.00 · Balance $200.50').waitFor();
 await click('Refresh from BILL');await staff.getByText('Register updated.').waitFor();
 await staff.reload();await staff.getByText('Applied $100.00 · Balance $200.50').waitFor();
 await staff.getByText(/Pending clearance \$50.00 · BILL amount due \$150.50/).waitFor();
 assert.equal(await staff.getByText(/0ipExample/).count(),1);assert.equal(attempts,1);assert.equal(mail.length,4);
 assert.equal(exchanges,4);
 console.log('PASS four simulated Google exchanges for one read-only probe, one issue and two refreshes, none for list or reload');
 await staff.screenshot({path:join(out,'mock-payment.png'),fullPage:true});
 console.log('PASS mocked BILL payment reflected after reload, one creation, one paid allocation, $200.50 balance including $50 pending, $150.50 due');
 console.log('PASS two browser pages, staff and guest SQL roles, persistence after reload, one-time link, $300.50 approved, four captured emails with no price or note, signed terms, completion and blocked BILL writes')
}finally{globalThis.fetch=originalFetch;await browser.close();await db.close()}
