const metrics={
 attendance:'Joined this workshop',start:'Finished the first lesson step',complete:'Completed the lesson',
 bingo:'Marked a called Bingo term',quiz:'Won a buzzer race',next:'Reported choosing a next step',handoff:'Clicked a provider link'
};
export function menu(s,standalone,tab,nav,btn,seats,actor){
 const host=s.host,live=s.state==='Live',closed=s.state==='Closed';
 const invitation=host&&!closed&&window.invite&&Date.parse(window.invite.until)>Date.now()?
  `<details id="invite"><summary>Invite students</summary>Open College Application Playbook → Money Lab. Enter <strong>${window.invite.code}</strong> before ${new Date(window.invite.until).toLocaleTimeString()}. Share only with your group.</details>`:'';
 const coverage=host?`<details id="counts"><summary>Participation · ${s.counts.attendance} ${standalone?'of '+s.size+' seats':'students'} joined</summary>
 <p>Each seat counts once per activity, even after refresh. These totals include people who have left. Resetting games keeps these totals.</p>
 ${Object.entries(metrics).map(([k,v])=>`<div class="row meter">${v}<b>${s.counts[k]} / ${s.size}</b></div>`).join('')}
 <p>Provider clicks don’t confirm an application or award. ${standalone?'Only practice roles on this device count.':'Counts refresh automatically while this session is open.'}</p></details>`:'';
 const tools=closed?'<p role="status">Workshop closed</p>':host?`<details id="tools"><summary>Facilitator tools</summary>
 ${btn('Display mode','project')+btn('Print kit','print')}
 ${s.state==='Paused'?btn('Reset games','reset')+btn('Close session','close'):'<p>Pause the workshop to reset games or close the session.</p>'}
 </details>`:'';
 const demo=standalone?`<details id="demo"><summary>Offline rehearsal · Switch role or group</summary>
 <p>This file works on one device. Choose a player to mark a card, then switch back to Host to call the next clue. Separate downloads do not connect.</p>
 <label>View as <select id="role">${['Host',...seats].map(x=>'<option '+(x===actor?'selected':'')+'>'+x+'</option>').join('')}</select></label>
 ${btn('Switch to cohort '+(s.id==='A'?'B':'A'),'switch')+btn('Reset both demos','fresh')}</details>`:'';
 return `<section class="toolbar" aria-label="Workshop controls">
 <div class="row"><p class="kicker">Cohort ${s.id} · ${s.state} · ${host?'Facilitator':s.person.alias}</p>
 ${host&&!closed?(live?btn('Pause','pause'):btn(s.state==='Lobby'?'Start workshop':'Resume','start',0,'go')):''}</div>
 ${!host&&!standalone?'<b>Now playing · '+tab+'</b>':`<label>Activity <select id="activity">${nav.map(x=>'<option '+(x===tab?'selected':'')+'>'+x+'</option>').join('')}</select></label>`}
 ${invitation+coverage+tools+demo}</section>`
}
