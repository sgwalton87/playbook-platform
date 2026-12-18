import {chromium} from 'playwright';
import {readFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const out=process.argv[2]||'.';mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
 const p=await browser.newPage({viewport:{width:1120,height:800}});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(4000);
 await p.setContent(readFileSync('offline.html','utf8'));
 const click=name=>p.getByRole('button',{name,exact:true}).click();
 await click('Start workshop');
 for(let i=0;i<4;i++)await click('Next activity');
 const chart=p.locator('main .penny');
 await chart.screenshot({path:join(out,'penny.png')});
 assert.equal(await chart.locator('tbody tr').count(),31);
 for(const [day,value] of [[27,'$671,088.64'],[28,'$1,342,177.28'],[31,'$10,737,418.24']]){
  await chart.locator('input').fill(String(day));
  assert.ok((await chart.locator('output').innerText()).includes(value))
 }
 await chart.locator('input').fill('28');
 await p.setViewportSize({width:360,height:800});
 await p.evaluate(()=>window.scrollTo(0,0));
 await p.screenshot({path:join(out,'menu.png'),fullPage:true});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.setViewportSize({width:1120,height:800});
 await p.locator('#activity').selectOption('Team Quiz');
 await p.screenshot({path:join(out,'offline-board.png'),fullPage:true});
 await click('College Money for 300');await click('Open buzzers');await click('Comets buzzed');await click('Incorrect −300');await click('Return to board');await click('College Money for 100');await click('Correct +100');await click('Return to board');
 await p.locator('#tools summary').click();await click('Display mode');assert.equal(await p.getByText('Participation ·',{exact:false}).isVisible(),false);await click('Exit display');
 await p.pdf({path:join(out,'print-kit.pdf'),format:'Letter',margin:{top:'0.55in',bottom:'0.55in',left:'0.55in',right:'0.55in'}});
 await p.setViewportSize({width:360,height:800});
 await p.locator('#demo summary').click();await p.locator('#role').selectOption('Player 1');await p.locator('#activity').selectOption('Bingo');
 await p.locator('#role').selectOption('Host');
 assert.ok((await p.locator('#counts summary').innerText()).includes('1 of 10'));
 await p.locator('#role').selectOption('Player 1');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await p.locator('#role').selectOption('Host');
 await p.getByText('Choose a clue',{exact:true}).click();
 await p.locator('[data-op="call"][data-n="3"]').click();
 await click('Teach this clue · 30 sec');
 await p.getByText('Ask the room').waitFor();await click('Back to Bingo');
 await p.locator('#role').selectOption('Player 1');
 await p.locator('#demo summary').click();
 await p.locator('[data-op="mark"][data-n="3"]').click();
 await p.locator('dialog[open] h2').waitFor();
 await p.screenshot({path:join(out,'student-lesson.png')});
 await click('Back to Bingo');
 await p.locator('#panel').screenshot({path:join(out,'student-card.png')});
 await p.locator('#activity').selectOption('Solo practice');await p.getByText('Practice quiz questions').click();await p.locator('.flash').click();await p.waitForTimeout(550);await p.locator('.flash').screenshot({path:join(out,'flip.png')});await p.emulateMedia({reducedMotion:'reduce'});await p.locator('.flash').press('Enter');assert.equal(await p.locator('.flash span').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s');await p.emulateMedia({reducedMotion:'no-preference'});assert.equal(await p.locator('.flash').getAttribute('aria-pressed'),'false');await click('Next question');await p.locator('#activity').selectOption('Cash for College');
 assert.equal(await p.locator('input,iframe,textarea').count(),0);
 await p.locator('img').evaluate(e=>e.decode());
 await p.locator('#activity').selectOption('Solo practice');
 for(let i=0;i<24;i++){
  const n=i*7%24;
  await p.locator('[data-op="soloMark"][data-n="'+n+'"]').click();
  await p.locator('dialog[open] audio').waitFor();
  const duration=await p.locator('dialog audio').evaluate(async a=>{
   if(!a.paused)throw Error('Unexpected autoplay');
   await a.play();return a.duration
  });
  assert.ok(Math.abs(duration-30)<.2);
  await click('Back to Bingo');
 }
 assert.equal(await p.locator('button[data-op="soloMark"][aria-pressed=true]').count(),24);
 await p.goto('about:blank');await p.setContent(readFileSync('solo.html','utf8'));
 assert.equal(await p.locator('#role').count(),0);
 await p.locator('button[data-op="soloMark"][data-n="3"]').click();
 await p.locator('dialog summary').click();
 await p.getByText('Divide $40 by four weeks.',{exact:false}).waitFor();
 await click('Back to Bingo');
 await p.locator('details').filter({hasText:'Replay lessons'}).locator('summary').click();
 await p.locator('[data-op="teach"]').click();
 await p.locator('dialog[open] #topic').waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS 24 spoken lessons, host and learner teaching options, participation, penny chart, offline run, automatic scoring, display mode, print, 360px player card, solo, QR decode');
}finally{await browser.close()}
