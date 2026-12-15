import {buildSync} from 'esbuild';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {scope} from './reports.mjs';
import {delivery} from './delivery.mjs';

const out=process.argv[2],life=process.env.LIFE_REHEARSAL==='enabled';
mkdirSync(join(out,'evidence'),{recursive:true});
const js=buildSync({entryPoints:['preview.mjs'],write:false,bundle:true}).outputFiles[0].text;
const page=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>Playbook · Operations rehearsal</title><style>
*{box-sizing:border-box}body{margin:0;color:#132e46;background:#edf3f4;font:16px/1.5 system-ui}header{background:#102a45;color:white;border-top:5px solid #ff984a;padding:20px;text-align:center}header b{letter-spacing:.12em}nav,main{margin:16px auto;max-width:890px;padding:12px}main{background:white;padding:clamp(16px,4vw,38px);border-radius:20px}h1{font-size:clamp(28px,4vw,42px);line-height:1.1;margin:0}button,select{border:1px solid #b3c4cb;color:#102a45;font:inherit;font-weight:650;border-radius:11px;padding:10px;margin:3px;max-width:98%;background:white;cursor:pointer}button:hover,button[aria-pressed=true],main button:enabled{background:#096955;color:white}button:disabled{opacity:.6;cursor:default}.row{border-bottom:1px solid #dfebef;padding:12px 0;display:flex;justify-content:space-between;flex-wrap:wrap;gap:5px}.row b{color:#095d54}meter{width:100%;height:26px}summary{cursor:pointer}button:focus-visible,select:focus-visible{outline:3px solid #e47c21}
small{color:#8b410a;font-weight:750;letter-spacing:.1em;text-transform:uppercase}h1{margin-top:8px}nav{display:flex;flex-wrap:wrap;gap:4px}nav button{flex:auto;margin:0;font-size:15px}progress{accent-color:#096955;width:100%}.stats{display:grid;grid-template-columns:repeat(3,1fr);border-radius:14px;overflow:hidden;background:#102a45;color:#dde9ef}.stats div{padding:18px}.stats b{display:block;color:white;font-size:clamp(20px,3vw,30px)}.stats div:last-child{background:#095d54}.task,.hold{border-radius:12px;padding:18px;margin:16px 0}.task{background:#edf7f3}.task button{margin:8px 8px 0 0}main #do-stop{background:white;color:#8b3411}.hold{background:#fff3de;color:#733d16;border-left:4px solid #ed963b}button{min-height:44px}@media(max-width:560px){.stats{display:block}.stats div{display:flex;align-items:center;justify-content:space-between;padding:9px 14px}nav button{width:44%}main{margin:0 8px}.task{padding:12px}header{font-size:14px}}
.invoice{margin:18px 0;padding:clamp(14px,3vw,28px);border:1px solid #cddddd;border-top:5px solid #076854;border-radius:14px}.invoice h2{margin:4px 0}.invoice .row:last-child{border:0;background:#edf7f3;padding:12px}.work{overflow-wrap:anywhere}.work label{display:block;font-weight:650;margin:14px 0}.work input,.work select{display:block;margin-top:5px;border:1px solid #809db0;border-radius:8px;padding:11px;font:inherit;width:100%;background:white;color:#102a45}.work button{max-width:100%;white-space:normal;margin:6px 6px 6px 0}.work pre{white-space:pre-wrap;font:inherit}.work summary{cursor:pointer;color:#095d54;font-weight:bold;padding:10px 0}.work [role=alert]{color:#932b0a}</style><header><b>PLAYBOOK / OPERATIONS</b><br>Fictional rehearsal · All external actions disabled</header><nav aria-label="Workflow"></nav><main aria-live="polite"></main><script>window.practiceLife=${life};${js}</script></html>`;
writeFileSync(join(out,'Operations.html'),page);
writeFileSync(join(out,'Workshops.html'),page.replace('window.practiceLife=', 'window.openWorkshops=true;window.practiceLife='));
const r=delivery();
writeFileSync(join(out,'period.json'),JSON.stringify(scope));
writeFileSync(join(out,'snapshot.json'),JSON.stringify(r.read(true).rows));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
for(const width of [360,1200]){
 const p=await browser.newPage({viewport:{width,height:840}}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>errors.push(r.url()));
 await p.setContent(page);p.setDefaultTimeout(3000);
 const click=id=>p.locator('#'+id).click(),see=t=>p.getByText(t,{exact:false}).first().waitFor();
 const shot=async name=>{assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await p.screenshot({fullPage:true,path:join(out,'evidence',name+'-'+width+'.png')})};
 await shot('overview');await click('tab0');await shot('queue');await click('stop');await see('Do not contact');
 await click('tab-2');
 const fill=(name,value)=>p.locator('[name="'+name+'"]').fill(value);
 const act=key=>p.locator('button[value="'+key+'"]').click();
 for(const rate of [true,false]){
  await fill('org','Community Center');await fill('title','Family learning');
  await fill('date',rate?'2027-03-01':'2027-04-01');await fill('count','2');await fill('target','9999');
  await act('invite');
  if(!rate)await p.locator('[name=kind]').selectOption('honorarium');
  await fill('amount',rate?'150':'300');await see('Total $300.00');
  assert(!/9,999|9999|Private goal/.test(await p.locator('main').innerHTML));
  await shot(rate?'rate':'honorarium');await act('propose');await see('Private goal');
  await act(rate?'Approved':'Declined');await p.locator('main summary').click();
  assert(!(await p.locator('main pre').innerText()).includes('9,999'));
  if(rate){
   await act('draft');await act('issue');await fill('amount','150');await act('receive');
   await see('Balance $150.00');await fill('amount','150');await act('receive');await see('Balance $0.00');
   await p.getByText('New invitation',{exact:true}).click();
  }else{
   await see('1 approved · 1 declined');await see('Received $300.00');await shot('decisions');
  }
 }
 await click('tab1');await see('$15,000');await click('do-reply');await click('do-sign');await shot('deal');
 await click('tab2');await see('Verify issued PO');await click('do-po');
 await click('tab3');
 await click('checkAccount');await see('Blocked. This account');await shot('account');await click('do-draft');
 await see('Unsent draft');await see('Invoice total');await shot('draft');
 await click('tab2');await click('do-withdraw');await click('tab3');
 assert.equal(await p.locator('#do-issue').count(),0);await click('do-po');
 for(const op of ['issue','partial','settle','reverse'])await click('do-'+op);await see('reversed');await see('Resolve reversal');await see('$2,000');await shot('ledger');
 await click('tab-1');await see('Purchase order withdrawn');await see('$12,990');await shot('audit');
 await click('tab4');await see('56.25%');await shot('report');await click('chart');await click('revoke');await see('Access denied');assert.equal(await p.getByText('56.25%',{exact:false}).count(),0);
 const hidden=async()=>{await click('tab5');await see('Completion count unavailable');assert.equal(await p.getByText(/^\d+ completed$/).count(),0);await click('tab4')};
 await hidden();await click('revoke');await click('missing');await see('Missing evidence');await shot('hold');await hidden();
 await click('correct');await see('Independent review required');await hidden();await click('approve');
 await see('81.25%');await shot('corrected');await click('tab5');await see('13 completed');
 await click('tab4');await click('restore');await click('approve');await click('tab5');await see('12 completed');
 if(life){await click('tab6');await see('$400');await click('rewind');await see('$730');await click('rewind');await click('rent');await see('-$100');await click('car');await see('$350');await shot('future')}
 assert.deepEqual(errors,[]);console.log('PASS',width,'px, no network or console exceptions, Life flag',life)
}
}finally{await browser.close()}
