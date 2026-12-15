import {notebook} from './notes.mjs';
import {linkStore,offerPage} from './offer-links.mjs';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {eventBook,seats} from './event-state.mjs';

// One ephemeral test event on loopback. Capabilities never appear in request URLs.
const token=()=>randomBytes(24).toString('hex');
export function serve(file){
 const links=linkStore(),notes=notebook();
 const html=readFileSync(file,'utf8').replace("connect-src data:;","connect-src data: 'self';");
 const host=token(),backup=token(),keys=new Map(seats.map(s=>[token(),s])),book=eventBook();
 const guest=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Playbook • Family money night</title>
 <style>body{font:18px/1.5 system-ui;max-width:440px;margin:8vh auto;padding:24px;color:#102a45;border-top:6px solid coral}button{display:block;font:inherit;background:#096955;color:white;border:0;border-radius:10px;padding:12px;margin:14px 0}</style>
 <b>PLAYBOOK / PRACTICE EVENT</b><h1>Family money night</h1><p>Use your own guest link. Do not enter personal information.</p><p role="status"></p><label><input type="checkbox"> I agree to follow-up about this event</label>
 <button value="register">Preregister</button><button value="attend">Check in now</button><button value="withdraw">Withdraw follow-up consent</button>
 <script>const statusBox=document.querySelector('[role=status]');
 async function run(action){
 try{
 const r=await fetch('/check',{method:'POST',headers:{Authorization:'Bearer '+location.hash.slice(1),'Content-Type':'application/json'},body:JSON.stringify({action,consent:document.querySelector('input').checked})});
 if(!r.ok)throw Error();
 const data=await r.json();
 statusBox.textContent=data.seat+' · '+(data.attended?'Checked in':data.registered?'Preregistered':'Ready to register')+' · Follow-up '+(data.consent?'on':'off');
 document.querySelector('label').hidden=!!(data.attended||data.registered);
 for(const b of document.querySelectorAll('button'))b.hidden=b.value==='withdraw'?!data.consent:b.value==='attend'?!!data.attended:!!(data.registered||data.attended);
 }catch{statusBox.textContent='Link unavailable. Ask your facilitator.'}}
 for(const b of document.querySelectorAll('button'))b.onclick=()=>run(b.value);run();</script>`;
 let base;
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-src blob:; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; connect-src data: 'self'; frame-ancestors 'none'");
  const fail=()=>{res.writeHead(403);res.end()};
  if('http://'+req.headers.host!==base)return fail();
  if(req.method==='GET'&&['/','/guest','/offer'].includes(req.url)){
   res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(req.url==='/'?html:req.url==='/offer'?offerPage:guest)
  }
  if(req.method!=='POST'||req.headers.origin!==base||!req.headers.authorization?.startsWith('Bearer '))return fail();
  const key=req.headers.authorization.slice(7);
  try{
   let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>(req.url==='/notes'?4096:1024))return fail()}
   const data=JSON.parse(raw),{action,seat,consent,revision}=data;
   res.setHeader('Content-Type','application/json');
   if(req.url==='/notes'&&(key===host||key===backup))return res.end(JSON.stringify(notes(data,key===host?'Practice staff A':'Practice staff B')));
   if(req.url==='/offer')return res.end(JSON.stringify(links.guest(key,data)));
   if(req.url==='/workshops'&&key===host)return res.end(JSON.stringify(links.staff(data,base)));
   if(req.url==='/staff'&&key===host){
    if(action==='review')book.approve(revision,'Practice reviewer B');
    else if(action){if(revision!==book.read().revision)return fail();book.change(seat,action,consent)}
    return res.end(JSON.stringify({...book.read(),links:Object.fromEntries([...keys].map(([k,s])=>[s,base+'/guest#'+k]))}))
   }
   const name=keys.get(key);
   if(req.url!=='/check'||!name||!['register','attend','withdraw',undefined].includes(action))return fail();
   if(action)book.change(name,action,consent);
   const row=book.read().rows.find(r=>r.seat===name);
   res.end(JSON.stringify({seat:name,registered:!!row?.registered,attended:!!row?.attended,consent:!!row?.consent}))
  }catch{fail()}
 });
 server.on('close',links.close);
 return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>{
  base='http://127.0.0.1:'+server.address().port;
  resolve({server,url:base+'/#host='+host,backupUrl:base+'/#host='+backup})
 }))
}
if(process.argv[1]?.endsWith('/local-event.mjs')){
 const {url,backupUrl}=await serve(process.argv[2]);
 console.log(url);console.log('Practice staff B · notes only',backupUrl)
}
