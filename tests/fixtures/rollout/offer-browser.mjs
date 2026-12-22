import {serve} from './local-event.mjs';
import {chromium} from 'playwright';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {linkStore} from './offer-links.mjs';
import {templates} from '../../../lib/email/catalog.mjs';
import {renderTemplate,example} from '../../../lib/email/render-template.mjs';

assert.equal(new Set(templates.map(t=>t.event)).size,35);
for(const template of templates){
 const message=renderTemplate(template.event,{...example,org:'<img onerror=x>',target:'PRIVATE',title:'Test\r\nHeader'});
 assert(!message.html.includes('<img onerror')&&!message.html.includes('PRIVATE')&&!/[\r\n]/.test(message.subject));
 assert.equal(message.html.includes('cid:scholar-vault-seal'),template.event==='letter.sealed')
}
let clock=0;
const db=linkStore(()=>clock);
for(const [i,decision] of ['Approved','Declined','Expired'].entries()){
 const id='WS-'+(i+1);
 const token=db.staff({id,action:'invite',...example},'http://127.0.0.1:1234').offerLink.split('#')[1];
 const offer={action:'submit',kind:'rate',amount:'143.27'};
 if(decision==='Expired'){clock+=8*86400000;assert.throws(()=>db.guest(token,offer));break}
 assert.equal(db.guest(token,{action:'read'}).count,2);
 assert.deepEqual(db.guest(token,offer),{submitted:true});
 assert.equal(db.mailCount(),i*3+2);
 assert.throws(()=>db.guest(token,offer));
 assert.throws(()=>db.guest(token,{action:'read'}));
 assert(!db.staff({id,action:decision}).message.text.includes('$286.54'));
 assert(!JSON.stringify(db.letters()).includes('143.27'));assert(!JSON.stringify(db.letters()).includes('286.54'));
 assert.throws(()=>db.staff({id,action:'Approved'}));
 assert.equal(db.mailCount(),i*3+3)
}
db.close();
const out=process.argv[2],{server,url,backupUrl}=await serve(join(out,'Operations.html'));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
 const staff=await browser.newPage(),host=await browser.newPage({viewport:{width:360,height:800}});
 staff.setDefaultTimeout(7000);host.setDefaultTimeout(7000);
 await staff.goto(url);await staff.fill('#handoff','Next staff review');await staff.click('#saveNote');await staff.waitForSelector('text=Note saved.');
 const backup=await browser.newPage();
 await backup.goto(backupUrl);await backup.waitForSelector('text=Next staff review',{timeout:5000});
 await backup.fill('#handoff','I will follow up');await backup.click('#saveNote');await backup.waitForSelector('text=Note saved.');
 await staff.reload();await staff.waitForSelector('text=I will follow up');await staff.waitForSelector('text=Practice staff B');
 await staff.click('#tab-2');
 await staff.click('#example');await staff.fill('[name=target]','9999');
 await staff.click('#previewInvite');await staff.click('[value=invite]');
 const link=await staff.locator('#hostMail a').getAttribute('href');
 await host.goto(link);await host.waitForSelector('text=Cypress Family Center');
 assert.equal(await host.evaluate(async()=> (await fetch('/notes',{method:'POST',headers:{Authorization:'Bearer '+location.hash.slice(1)},body:JSON.stringify({account:'campus:Cypress Bay University'})})).status),403);
 assert(!(await host.content()).includes('9999'));
 const denied=await host.evaluate(async()=> (await fetch('/workshops',{method:'POST',headers:{Authorization:'Bearer '+location.hash.slice(1)},body:'{}'})).status);
 assert.equal(denied,403);
 await host.fill('[name=amount]','143.27');await host.waitForSelector('text=$286.54');
 await host.screenshot({path:join(out,'evidence','offer.png')});
 await host.click('button');await host.waitForSelector('text=Thank you.');
 assert(!(await host.innerText('body')).includes('143.27'));
 await staff.waitForSelector('text=$286.54');await staff.click('[value=Approved]');
 assert(!(await staff.innerText('#decisionMail')).includes('$286.54'));
 assert(!(await staff.innerText('#decisionMail')).includes('9,999'));
 await host.goto(link);await host.waitForSelector('text=This link is unavailable');
 assert.equal(await host.evaluate(async()=> (await fetch('/notes',{method:'POST',headers:{Authorization:'Bearer '+location.hash.slice(1)},body:JSON.stringify({account:'campus:Cypress Bay University'})})).status),403);
 console.log('PASS 35 templates, two decisions, expiry, single use, staff handoff, guest denial, private target and amount-free receipt and decision')
}finally{await browser.close();server.close()}
