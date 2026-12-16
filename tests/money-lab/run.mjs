// Exercise actual handlers in a temporary Next project with fictional cookies and a loopback storage double.
import {cpSync,mkdirSync,mkdtempSync,symlinkSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
const root=mkdtempSync(join(tmpdir(),'rooms-')),out=process.argv[2]||root;
const rows=new Map();
const storage=createServer(async(req,res)=>{
 let body='';for await(const c of req)body+=c;
 const {operation,item}=JSON.parse(body);
 const row=rows.get(item.id)||[...rows.values()].find(r=>r.code_digest===item.code_digest);
 let data=null;
 if(operation==='create'){rows.set(item.id,item);data=true}
 else if(operation==='read')data=row;
 else if(row&&row.revision===item.revision){
  if(operation==='save')Object.assign(row,{revision:row.revision+1,payload:item.payload});
  if(operation==='close')rows.delete(row.id);
  data=true;
 }
 res.setHeader('Content-Type','application/json');
 res.end(JSON.stringify({data}));
});
await new Promise(r=>storage.listen(0,'127.0.0.1',r));
const port=String(32000+Math.floor(Math.random()*12000));const origin='http://127.0.0.1:'+port;
function write(path,content){mkdirSync(join(root,path,'..'),{recursive:true});writeFileSync(join(root,path),content)}
symlinkSync(resolve('node_modules'),join(root,'node_modules'));
mkdirSync(out,{recursive:true});
for(const path of ['app/money-lab','app/api/workshop','lib/money-lab','lib/auth','lib/roles','lib/pbos/private-response.ts','public/assets/playbook-P.png','tsconfig.json','package.json'])cpSync(path,join(root,path),{recursive:true});
write('next.config.mjs','export default {devIndicators:false,webpack(c){c.cache=false;return c}}');
write('lib/supabase/server.ts',`import {cookies} from 'next/headers';
export async function requireUser(){
const id=(await cookies()).get('pilot')?.value;
return {user:id?{id}:null,supabase:{rpc:async(name,body)=>(await fetch(process.env.TEST_DB,{method:'POST',body:JSON.stringify(body)})).json(),from:t=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:t==='profiles'?{role:id.startsWith('host')?'admin':'scholar',onboarding_completed:true,is_active:true}:{slug:'college-application-playbook'}})};return q}}}}`);
const server=spawn(process.execPath,[resolve('node_modules/next/dist/bin/next'),'dev','--webpack','--hostname','127.0.0.1','--port',port],{cwd:root,stdio:'inherit',detached:true,env:{HOME:root,PATH:process.env.PATH,NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_MONEY_LAB_ENABLED:'enabled',MONEY_LAB_ROOM_SECRET:'a'.repeat(64),TEST_DB:'http://127.0.0.1:'+storage.address().port}});
let browser;
try{
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Local Next failed');try{if((await fetch(origin+'/money-lab')).status===403)break}catch{}await wait(200)}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
 async function seat(id){
  const p=await browser.newPage({viewport:{width:id.startsWith('host')?1080:390,height:860}});
  p.setDefaultTimeout(12000);await p.context().addCookies([{url:origin,name:'pilot',value:id,httpOnly:true}]);
  p.on('pageerror',e=>console.log('Browser error',e.message));
  await p.goto(origin+'/money-lab');return p
 }
 const click=(p,label)=>p.getByRole('button',{name:label,exact:true}).click();
 const [h,a,b,other]=await Promise.all(['hostA','A','B','outside'].map(seat));
 await click(h,'Create workshop');
 await h.locator('#invite summary').click();
 const code=await h.locator('#invite strong').innerText();
 await h.locator('#invite summary').click();
 await click(h,'Start workshop');
 await Promise.all([a,b].map(async p=>{await p.fill('input',code);await click(p,'Join workshop');await p.getByText(/Joined /).first().waitFor()}));
 await h.locator('#counts summary').filter({hasText:'2 students joined'}).waitFor();
 const room=[...rows.keys()][0];
 assert.equal((await other.request.get(origin+'/api/workshop',{headers:{'x-workshop':room}})).status(),403);
 const read=async p=>(await p.request.get(origin+'/api/workshop',{headers:{'x-workshop':room}})).json();
 const me=await read(a);assert.notEqual(me.person.variant,(await read(b)).person.variant);
 await a.reload();await click(a,'Resume workshop');await a.locator('#panel').waitFor();assert.deepEqual((await read(a)).person.layout,me.person.layout);
 await h.locator('#activity').selectOption('Bingo');
 await a.locator('button[data-op=mark]').first().waitFor();
 assert.notDeepEqual((await read(a)).person.layout,(await read(b)).person.layout);
 assert.equal(await a.locator('#activity').count(),0);
 await h.getByText('Choose a clue',{exact:true}).click();
 await h.locator('[data-op=call][data-n="3"]').click();
 await Promise.all([a,b].map(async p=>{
  await p.locator('[data-op=mark][data-n="3"][aria-label="Savings, called"]').click();
  await p.locator('dialog[open] audio').evaluate(el=>el.play());await click(p,'Back to Bingo');
 }));
 assert.equal((await read(h)).counts.bingo,2);
 await a.screenshot({path:join(out,'joined.png'),fullPage:true});
 await h.locator('#activity').selectOption('Team Quiz');
 await h.locator('.keyGrid').waitFor();
 assert.equal(await h.locator('.keyGrid span').count(),25);
 assert.equal((await a.request.get(origin+'/money-lab/content.mjs').then(r=>r.text())).includes('What is net price?'),false);
 await h.screenshot({path:join(out,'host-key.png'),fullPage:true});
 await click(h,'College Money for 300');
 await a.locator('.quiz .selected').waitFor();
 assert.equal(await a.getByText('What is net price?',{exact:false}).count(),0);
 assert.equal((await read(a)).answer,null);
 assert.equal(await a.locator('[data-op=right]').count(),0);
 await a.screenshot({path:join(out,'green.png'),fullPage:true});
 await click(h,'Correct +300');
 await a.locator('.solution').waitFor();await wait(400);
 assert.equal((await read(a)).answer,'What is net price?');
 assert.deepEqual((await read(b)).board.scores,[300,0]);
 await a.screenshot({path:join(out,'graded.png'),fullPage:true});
 await click(h,'Return to board');
 await click(h,'College Money for 200');await click(h,'Incorrect −200');
 await b.getByText('Comets · Incorrect -200 points').waitFor();
 assert.deepEqual((await read(a)).board.scores,[100,0]);
 await click(h,'Pause');await h.locator('#tools summary').click();h.once('dialog',d=>d.accept());await click(h,'Close session');
 await h.getByText('Workshop closed',{exact:false}).first().waitFor();assert.equal(rows.size,0);
 console.log('PASS two simultaneous joins, independent Bingo marks, replay, narration, outside denial and close');
}finally{await browser?.close();if(server.pid&&server.exitCode===null)process.kill(-server.pid,'SIGTERM');storage.close();await wait(700);rmSync(root,{recursive:true,force:true})}
