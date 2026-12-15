import {eventBook,seats,outcomes} from './event-state.mjs';
import {download} from './pdf.mjs';
const local=eventBook();
const host=/^#host=[a-f0-9]{48}$/.test(location.hash)&&location.hostname==='127.0.0.1'?location.hash.slice(6):null;
let state=local.read(),focus=seats[0],error='',poll;
const time=s=>s?new Date(s).toLocaleString():'—';
export function brief(){
 const present=state.rows.filter(r=>r.attended);
 return '<section class="task"><small>Family money night · Practice roster</small><h2>Who came and what happened?</h2>'+
 '<p>'+state.rows.filter(r=>r.registered).length+' preregistered · '+present.length+' attended · '+present.filter(r=>r.consent).length+' opted into follow-up</p>'+
 (present.map(r=>'<p><b>'+r.seat+'</b> · '+time(r.attended)+' · '+r.outcome+' · '+(r.consent?'Follow-up allowed':'No outreach')+'</p>').join('')||'<p>Check in a fictional guest under Events to see their visit here.</p>')+
 '<button id="tab-3">Open event roster</button></section>'
}
async function sync(body){
 if(!host)return local.read();
 const res=await fetch('/staff',{method:'POST',headers:{Authorization:'Bearer '+host,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
 if(!res.ok)throw Error('Roster unavailable. Refresh and check the current revision.');
 return res.json()
}
export function leave(){clearInterval(poll)}
export function events(main){
 leave();
 const wrap=document.createElement('div');wrap.className='event';main.replaceChildren(wrap);
 const find=id=>wrap.querySelector('#'+id);
 async function perform(action,seat=focus,consent=false){
  try{
   if(!host){
    if(action==='review')local.approve(state.revision,'Practice reviewer B');
    else if(action)local.change(seat,action,consent)
   }
   const next=await sync({action,seat,consent,revision:state.revision});
   if(next.revision>=state.revision)state=next;
   error=''
  }catch{error='Check the current roster and finish all pending outcomes before review.'}
  if(wrap.isConnected)draw()
 }
 function draw(){
  const {rows,revision,reviewed,history}=state,arrived=rows.filter(r=>r.attended),chosen=rows.find(r=>r.seat===focus);
  const url=host&&state.links?.[focus];
  wrap.innerHTML='<small>Events / Cypress · Practice only</small><h1>Family money night</h1><p>Registration reserves a seat. Check-in records arrival. Neither proves lesson completion. Times use your local time zone.</p>'+
   '<section class="stats"><div>Preregistered<b>'+rows.filter(r=>r.registered).length+'</b></div><div>Attended<b>'+arrived.length+'</b></div><div>Walk-ins<b>'+arrived.filter(r=>!r.registered).length+'</b></div></section>'+
   '<section class="task"><label>Choose a fictional guest<select id="guest">'+seats.map(s=>'<option '+(s===focus?'selected':'')+'>'+s+'</option>').join('')+'</select></label>'+
   (url?'<a target="_blank" rel="noreferrer" href="'+url+'">Open private registration and sign-in link for '+focus+'</a><p>This link works only on the local test server. Use one link per guest.</p>':host?'Connecting to the test roster…':'<p>Offline preview · Try both steps here. The local server version also supplies individual guest links.</p>')+
   (!chosen?'<label><input style="width:auto;display:inline" type="checkbox" id="consent"> I agree to follow-up about this event</label><button id="register">Preregister</button>':'')+
   (!chosen?.attended?'<button id="attend">'+(chosen?'Check in':'Check in as walk-in')+'</button>':'<b>Checked in</b>')+
   (chosen?.consent?'<button id="withdraw">Withdraw follow-up consent</button>':'')+'</section>'+
   '<h2>Guest list · Revision '+revision+'</h2><p role="alert">'+error+'</p>'+
   rows.map(r=>'<article class="invoice"><b>'+r.seat+'</b> · '+(r.attended?'Attended':'Awaiting arrival')+'<p>Registered '+time(r.registered)+'<br>Arrival '+time(r.attended)+'<br>Follow-up '+(r.consent?'permitted':'off')+'</p>'+
   (r.attended?'<label>Outcome for '+r.seat+'<select data-seat="'+r.seat+'">'+outcomes.map(o=>'<option '+(o===r.outcome?'selected':'')+'>'+o+'</option>').join('')+'</select></label>':'')+'</article>').join('')+
   (reviewed?'<div class="task">Reviewed by '+reviewed.reviewer+' · '+time(reviewed.at)+' · Revision '+reviewed.revision+'</div><button id="eventPdf">Download attendance summary (PDF)</button>':rows.length?'<button id="review">Simulate independent roster review</button>':'')+
   '<p>Review applies only to this practice roster. Changes reopen review. No messages are sent.</p><details><summary>Activity history</summary>'+history.map(h=>'<p>'+h.seat+' · '+h.action+' · '+time(h.at)+'</p>').join('')+'</details>';
  find('guest').onchange=e=>{focus=e.target.value;draw()};
  for(const key of ['register','attend','withdraw','review'])if(find(key))find(key).onclick=()=>perform(key,focus,!!find('consent')?.checked);
  wrap.querySelectorAll('[data-seat]').forEach(s=>s.onchange=()=>perform(s.value,s.dataset.seat));
  if(reviewed)find('eventPdf').onclick=async e=>{
   const button=e.currentTarget;
   try{
    const latest=await sync({});
    if(latest.revision!==revision||!latest.reviewed)return perform();
    await download(button,'Family money night',[{title:'Attendance',lines:['Preregistered   '+rows.filter(r=>r.registered).length,'Attended   '+arrived.length,'Walk-ins   '+arrived.filter(r=>!r.registered).length]},
     {title:'Outcomes',lines:outcomes.slice(1).map(o=>o+'   '+arrived.filter(r=>r.outcome===o).length)},
     {title:'Reviewed by '+reviewed.reviewer,lines:[reviewed.at+'   /   Revision '+revision]}],'Practice roster   /   Aggregate only',()=>state.revision===revision)
   }catch{error='Check the roster connection.';draw()}
  }
 }
 draw();
 if(host){
  perform();
  poll=setInterval(async()=>{
   try{
    const next=await sync({});
    if(wrap.isConnected&&(next.revision>state.revision||!state.links)){state=next;draw()}
   }catch{if(wrap.isConnected)wrap.textContent='Test server disconnected. Reopen Events after reconnecting.'}
  },1500)
 }
}

// Do not show stale consent after a guest changes the roster from another tab.
export function watchBrief(main){
 if(!host)return;
 const section=main.querySelector('#visits');
 section.textContent='Checking the event roster…';
 async function refresh(){
  try{
   const next=await sync({});
   if(!section.isConnected)return;
   if(next.revision>=state.revision)state=next;
   if(section.dataset.revision!==String(state.revision)){
    section.innerHTML=brief();
    section.dataset.revision=String(state.revision)
   }
  }catch{
   section.textContent='Roster unavailable. Follow-up is on hold.';
   delete section.dataset.revision
  }
 }
 refresh();poll=setInterval(refresh,1500)
}
