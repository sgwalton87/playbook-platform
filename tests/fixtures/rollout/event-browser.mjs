import {chromium} from 'playwright';
import {serve} from './local-event.mjs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const out=process.argv[2],{server,url}=await serve(join(out,'Operations.html'));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
 const host=await browser.newPage(),guest=await browser.newPage({viewport:{width:360,height:770}});
 host.setDefaultTimeout(6000);guest.setDefaultTimeout(6000);
 await host.goto(url);await host.click('#tab-3');
 const link=await host.locator('main a').getAttribute('href');
 await guest.goto(link);await guest.waitForSelector('text=Ready to register');
 await guest.check('input');await guest.click('button[value=register]');await host.waitForSelector('text=Awaiting arrival');
 await guest.click('button[value=attend]');await guest.waitForSelector('text=Checked in');
 await host.waitForSelector('text=Follow-up permitted');
 await guest.screenshot({path:join(out,'evidence','guest.png')});
 await host.selectOption('[data-seat]','Plan created');
 await host.click('#review');await host.waitForSelector('#eventPdf');
 const denied=await guest.evaluate(async()=> (await fetch('/staff',{method:'POST',headers:{Authorization:'Bearer '+location.hash.slice(1)},body:'{}'})).status);
 assert.equal(denied,403);
 await host.click('#tab5');await host.waitForSelector('text=Follow-up allowed');
 await guest.click('button[value=withdraw]');await host.waitForSelector('text=No outreach');
 await host.click('#tab-3');await host.waitForSelector('text=Follow-up off');
 assert.equal(await host.locator('#eventPdf').count(),0);
 await host.click('#tab5');await host.waitForSelector('text=No outreach');
 console.log('PASS separate guest, staff, registration, attendance, outcome, review, denial and consent withdrawal');
}finally{await browser.close();server.close()}
