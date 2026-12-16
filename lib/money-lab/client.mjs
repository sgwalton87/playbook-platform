import {teach} from './coach.mjs';
import {menu} from './menu.mjs';
import {pennyChart,explore} from './penny.mjs';
let day=28;
document.addEventListener('input',e=>{if(e.target.id==='day')day=explore(e.target)});
import {terms,tiles,categories} from './content.mjs';
import {cards,teams,createRoom,act,view,wins} from './engine.mjs';
import {lesson,version} from './lesson.mjs';
import {resources} from './resources.mjs';
const $=s=>document.querySelector(s);
const standalone=!!window.practice;
const cash=location.pathname==='/cash-for-college';
const soloDemo=standalone&&(window.soloOnly||location.hash==='#solo');
const stateKey='lab-demo-'+version;
let rooms,actor='Host',group='A',s,tab=cash?'Cash for College':'Lesson',message='',practice=0,practiceMarks=[],practiceCalls=[],solo=0,check='',project=false,locked=false;
if(soloDemo){tab='Solo practice';practice=3}
const seats=Array.from({length:10},(_,i)=>'Player '+(i+1));
const nav=['Lesson','Bingo','Team Quiz','Solo practice','Cash for College'];
const btn=(label,op,n=0,cls='',disabled=false,attrs='')=>'<button type="button" data-op="'+op+'" data-n="'+n+'" class="'+cls+'" '+(disabled?'disabled':'')+' '+attrs+'>'+label+'</button>';
const qr=()=>resources().replace('QR_SOURCE',window.qr);
function revive(){
 let cache;try{cache=JSON.parse(localStorage.getItem(stateKey))}catch{}
 rooms={};for(const id of ['A','B']){
  const saved=cache?.[id];rooms[id]=saved?{...saved,events:new Set(saved.events),people:new Map(saved.people)}:createRoom(id,'Host',seats)
 }
}
function persist(){try{localStorage.setItem(stateKey,JSON.stringify(rooms,(_,v)=>v instanceof Set||v instanceof Map?[...v]:v))}catch{}}
function paint(){
 const opened=new Set([...document.querySelectorAll('main details[open]')].map(d=>d.id||d.querySelector('summary').textContent));
 const focus=document.activeElement,old=focus?.dataset?.op,index=focus?.dataset?.n;
 if(cash){$('main').innerHTML=qr();return}
 const {state,board:b}=s,live=state==='Live';
 if(soloDemo){$('main').innerHTML='<div id="msg" role="status"></div><div id="panel">'+soloView()+'</div>';$('[id=msg]').textContent=message;return}
 if(project){$('header').hidden=true;$('main').hidden=true;$('#project').hidden=false;
 $('#project').innerHTML=btn('Exit display','project')+'<h1>'+tab+'</h1>'+(state!=='Live'?'<h2>'+state+'</h2>':tab==='Team Quiz'?quiz(true):tab==='Bingo'?'<h2>'+ (terms[b.called.at(-1)]?.[1]||'Listen for the first clue')+'</h2>':'<h2>'+lesson[s.step][0]+'</h2><p>'+lesson[s.step][1]+'</p>'+(s.step===4?pennyChart(day):''));return}
 $('header').hidden=false;$('main').hidden=false;$('#project').hidden=true;$('#project').replaceChildren();
 $('main').innerHTML=menu(s,standalone,tab,nav,btn,seats,actor)+'<div role="status" id="msg"></div><div id="panel"></div>';
 $('#msg').textContent=message;
 $('#panel').innerHTML=tab==='Cash for College'?qr():tab==='Lesson'?learn():tab==='Solo practice'?soloView():!live?'<article><h2>'+state+'</h2>Games require a live workshop. Lessons and official links remain available.</article>':tab==='Bingo'?bingo():quiz(false);
 document.querySelectorAll('main details').forEach(d=>{if(opened.has(d.id||d.querySelector('summary').textContent))d.open=true});
 if(old)document.querySelector('button[data-op="'+old+'"][data-n="'+index+'"]')?.focus({preventScroll:true});
}
function learn(){
 const i=s.host?s.step:s.person.step, row=lesson[i];
 if(!row)return '<article><h2>Practice complete</h2>Choose one action to take privately. '+btn('I chose a next step','next')+btn('Open aid guide','tab',4)+'</article>';
 const [heading,body,q,options,correct,why]=row;
 return '<div class="hero"><small>Claim Your Future • The Money Lab</small><h1>'+heading+'</h1><p>'+body+'</p><progress value="'+(i+1)+'" max="'+lesson.length+'"></progress> '+(i+1)+' of '+lesson.length+'</div>'+
 (i===4?pennyChart(day):'')+
 (q?'<article><h3>'+q+'</h3>'+options.map((x,j)=>btn(x,'answer',j)).join('')+(check?'<p class="notice">'+check+'</p>':'')+(s.host?'<details><summary>Facilitator key</summary>'+why+'</details>':'')+'</article>':'')+
 (i===5?btn('Try Bingo or a quiz solo','tab',3):'')+(i>=7?btn('Open aid guide','tab',4):'')+
 (s.host?'<p>'+btn('Previous','step',i-1,'',i===0||s.state!=='Live')+btn('Next activity','step',i+1,'go',i===lesson.length-1||s.state!=='Live')+'</p><details><summary>Run sheet</summary>'+lesson.map((r,j)=>btn((j+1)+' · '+r[0],'step',j,'',s.state!=='Live')).join('')+'<p>Read the prompt. Give teams thinking time. At Play it, open Bingo or Team Quiz. Keep all private checks off the projector. Use the print kit if devices fail.</p></details>':
 (q?check===why?btn('Continue','advance',correct,'go'):'':btn(i===9?'Finish practice':'Continue','advance',0,'go'))+'<p>Facilitator is on '+lesson[s.step][0]+'. Your practice position is private.</p>');
}
function card(v,marks,calls,op,layout=cards[v]){
 return '<div class="grid card">'+layout.map(n=>n===-1?'<b><i class="mark"></i>FREE</b>':btn(({Diversification:'Diver&shy;si&shy;fi&shy;ca&shy;tion',Scholarship:'Scholar&shy;ship',Investing:'In&shy;vest&shy;ing',Emergency:'Emer&shy;gency',Checking:'Check&shy;ing',Compound:'Com&shy;pound'})[terms[n][0]]||terms[n][0].replace('Emergency fund','Emer&shy;gency fund').replace('Compound interest','Com&shy;pound interest'),op,n,marks.includes(n)?'on':'',false,'aria-pressed="'+marks.includes(n)+'" aria-label="'+terms[n][0]+(calls.includes(n)?', called':', not called')+'"')).join('')+'</div>'
}
function bingo(){
 const b=s.board,n=b.called.at(-1);
 return '<h2>Financial Bingo</h2>'+(s.host?'<details><summary>How players join</summary><p>'+(standalone?'Open Facilitator tools and print a set of 60 unique cards for a group in the room. Use one card per player. Check paper wins aloud. Separate copies of this file won’t sync.':'Each assigned player opens Money Lab in their own signed-in test session and selects Bingo under Activity. Everyone in this cohort hears the same clues. Refresh keeps each player’s card.')+'</p></details>':'')+'<p>Mark a term when you hear its clue. Five across, down or diagonal wins. The center is free.</p><article aria-live="polite"><small>Clue '+b.called.length+' of 24</small><h3>'+(terms[n]?.[1]||'Waiting for a clue')+'</h3>'+
 (s.host?(n===undefined?'':btn('Teach this clue · 30 sec','teach',n))+btn('Call next clue','random',0,'go',b.called.length===24)+'<details><summary>Choose a clue</summary>'+terms.map(([t],i)=>btn(t,'call',i,'',b.called.includes(i))).join('')+'</details>':'')+'</article>'+
 (s.host?b.claims.map(a=>'<article>'+a+' • Ask for a one-term explanation before confirming.'+btn('Explanation accepted','confirm',Number(a.split(' ')[1])-1)+'</article>').join(''):'<b>Card '+(s.person.variant+1)+' · '+s.person.marks.length+' marked</b>'+card(s.person.variant,s.person.marks,b.called,'mark',s.person.layout)+btn('Call Bingo','claim',0,'go',b.claims.includes(s.person.alias)||b.winners.includes(s.person.alias)))+
 '<p>Confirmed • '+(b.winners.join(', ')||'None yet')+'</p><details><summary>Review called clues</summary>'+b.called.map(i=>'<p>'+terms[i][1]+(s.host||s.person.marks.includes(i)?btn('Review '+terms[i][0],'teach',i):'')+'</p>').join('')+'</details>'
}
function quiz(display){
 const b=s.board,host=s.host&&!display,i=b.tile;
 const top='<div class="score">'+teams.map((t,j)=>'<div class="'+(j===b.turn?'active':'')+'">'+t+(j===b.turn?' · picks next':'')+'<br><strong>'+b.scores[j]+' pts</strong></div>').join('')+'</div>';
 const adjust=host?'<details id="adjust"><summary>Correct a score manually</summary>'+teams.map((t,j)=>'<p>'+t+' '+btn('−100','adjust',2*j)+btn('+100','adjust',2*j+1)+'</p>').join('')+'</details>':'';
 const board='<div class="grid quiz '+(host?'keyGrid':'')+'">'+categories.map(t=>'<b>'+t+'</b>').join('')+Array.from({length:25},(_,j)=>{
  const id=j%5*5+Math.floor(j/5),value=(1+id%5)*100,used=b.used.includes(id);
  const title=categories[j%5]+' for '+value;
  return btn((used?'<i class="mark"></i>':value)+(host?'<span>'+tiles[id][1]+'</span>':''),'pick',id,id===i?'selected':'',!host||used||i!==null,'aria-label="'+title+(id===i?', selected':'')+'"')
 }).join('')+'</div>';
 if(i===null)return top+'<h2>'+(b.used.length===25?'Round complete · '+(b.scores[0]===b.scores[1]?'Tie game':teams[b.scores[0]>b.scores[1]?0:1]+' win!'):teams[b.turn]+', choose a clue')+'</h2>'+
 (host?'<p><b>Facilitator answer key</b> · Use Display mode before sharing your screen.</p>':'<p>Call out the category and value for your facilitator.</p>')+board+adjust;
 const value=(i%5+1)*100,team=b.buzz??b.turn;
 const key=b.revealed?(s.answer||tiles[i][1]):host?tiles[i][1]:'';
 const outcome=b.outcome;
 const status=outcome?teams[outcome.team]+(outcome.points>0?' · Correct +':' · Incorrect ')+outcome.points+' points':b.open?'Buzz now':teams[team]+' · Answer aloud as a question';
 const face='<div class="hero gameFace '+(b.revealed?'solution':'chosen')+'" aria-live="polite"><i class="mark"></i><small>'+categories[Math.floor(i/5)]+' · '+value+'</small><h2>'+(b.revealed?key:tiles[i][0])+'</h2><p>'+status+'</p>'+
 (host&&!b.revealed?'<strong>Private answer · '+key+'</strong>':'')+'</div>';
 const controls=display?'':host?(b.revealed?btn('Return to board','finish',0,'go'):b.open?teams.map((t,j)=>btn(t+' buzzed','manual',j)).join(''):
 btn('Correct +'+value,'right',0,'go')+btn('Incorrect −'+value,'miss')+btn('Read aloud','speak')+(b.buzz===null?btn('Open buzzers','open'):'')):
 (b.open?btn('Buzz for '+teams[s.person.team],'buzz',0,'go'):'');
 return top+face+controls+board+adjust
}
function turn(el){
 if(!el||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 return el.animate([{transform:'perspective(700px) rotateY(-90deg)'},{transform:'perspective(700px) rotateY(0)'}],{duration:310,easing:'ease-out'});
}
function turnSquare(op,n,matched){
 const el=$('button[data-op="'+op+'"][data-n="'+n+'"]');
 const flip=turn(el);
 if(!matched)return;
 if(!flip)teach(n);
 else flip.onfinish=()=>{if(el.isConnected)teach(n)};
}
function soloView(){
 return (!standalone&&!s.host?'':'<details id="deck"><summary>Practice quiz questions</summary><article><button class="flash" data-op="flip" aria-pressed="false"><span><i class="mark"></i><small>'+categories[Math.floor(solo/5)]+' · '+(solo%5+1)*100+'</small><strong>'+tiles[solo][0]+'</strong>Flip for the answer ↻</span><span aria-hidden="true"><i class="mark"></i><small>Playbook · Answer</small><strong>'+tiles[solo][1]+'</strong>Flip back ↻</span></button>'+btn('Next question','soloQ')+'</article></details>')+'<h2>Solo Bingo</h2><p>Tap the term that matches the clue. Listen to a short lesson after each match.</p><article><small>'+practiceMarks.length+' of 24 matched</small><h3>'+(terms[practice]?.[1]||'All 24 terms complete. Review any lesson below.')+'</h3></article>'+card(0,practiceMarks,practiceCalls,'soloMark')+btn('Restart solo card','soloReset')+(practiceMarks.length?'<details><summary>Replay lessons</summary>'+practiceMarks.map(i=>btn(terms[i][0],'teach',i)).join('')+'</details>':'')
}
let queued;
async function sync(op,n=0){
 if(locked){
  if(op&&!queued)queued={op,n,rev:s?.rev};
  return
 }
 locked=true;
 try{
  let next;
  if(standalone){
   next=op?act(rooms[group],actor,s.rev,op,n):view(rooms[group],actor);
   persist()
  }else{
   const response=await fetch('/api/workshop',{cache:'no-store',headers:{'X-Workshop':window.roomId||''},...(op?{method:'POST',headers:{'Content-Type':'application/json','X-Workshop':window.roomId||''},body:JSON.stringify({rev:s.rev,op,n})}:{})});
   if(!response.ok)throw Error();
   next=await response.json()
  }
  if(!op&&s&&JSON.stringify(s)===JSON.stringify(next))return;
  const previous=s?.board;
  s=next;
  if(!standalone&&!s.host || !standalone&&(!previous||previous.screen!==s.board.screen)){
   if(tab!==nav[s.board.screen]){document.querySelector('dialog[open]')?.close();message='';check=''}
   tab=nav[s.board.screen]
  }
  if(op==='step'||op==='advance')check='';
  if(op==='close'&&!standalone)sessionStorage.removeItem('playbook-room');
  if(op==='join')message='Joined '+s.id;
  if(op==='next')message='Next step noted. No details collected.';
  paint();
  if(op==='mark')turnSquare(op,n,s.person.marks.includes(n));
  if(s.board.tile!==null&&(!previous?.revealed&&s.board.revealed||previous?.tile!==s.board.tile))turn($('.gameFace'));
 }catch{
  if(!op&&!standalone){$('main').innerHTML='<article>Workshop unavailable. <a href="/money-lab">Check your session or join again</a>.</article>';s=null;$('#project').hidden=true;$('main').hidden=false}
  else{message=op==='claim'?'You need a complete line of called terms.':op==='mark'?'Choose a term that has been called.':'Action unavailable or another team got there first. Check the board.';if(s)paint()}
  }finally{
  locked=false;
  const pending=queued;queued=null;
  if(pending&&s){
   if(pending.rev===s.rev)void sync(pending.op,pending.n);
   else {message='The board changed. Check the current clue before trying again.';paint()}
  }
 }
}
async function changeSeat(){
 s=null;check='';message='';await sync();
 if(s&&!s.host&&s.state!=='Closed')await sync('join');
}
document.addEventListener('change',e=>{
 if(e.target.id==='activity'){
  if(s.host&&s.state==='Live'&&!standalone){sync('screen',nav.indexOf(e.target.value));return}
  tab=e.target.value;message='';check='';paint();$('#activity').focus()}
 if(e.target.id==='role'){actor=e.target.value;changeSeat()}
});
document.addEventListener('click',e=>{
 if(cash)return;
 if(e.target.closest('a.cta')&&s&&!s.host){void sync('handoff');return}
 const el=e.target.closest('button[data-op]');if(!el||!s)return;
 let op=el.dataset.op,n=Number(el.dataset.n);message='';
 if(op==='flip'){
  const back=el.getAttribute('aria-pressed')!=='true';
  el.setAttribute('aria-pressed',String(back));
  el.children[0].setAttribute('aria-hidden',String(back));
  el.children[1].setAttribute('aria-hidden',String(!back));
  return
 }
 if(op==='teach'){teach(n,s.host&&tab==='Bingo');return}
 if(op==='tab'){tab=nav[n];check=''}
 else if(op==='project'){project=!project}
 else if(op==='switch'||op==='fresh'){if(op==='fresh'){if(!confirm("Reset both practice cohorts?"))return;try{localStorage.removeItem(stateKey)}catch{}revive()}else group=group==='A'?'B':'A';return changeSeat()}
 else if(op==='print')return window.print();
 else if(op==='answer'){const row=lesson[s.host?s.step:s.person.step];check=row[4]===n?row[5]:'Try again. Check the example above.'}
 else if(op==='soloQ'){solo=(solo+1)%tiles.length;paint();$('#deck').open=true;$('.flash').focus();return}
 else if(op==='soloReset'){practice=0;practiceCalls=[];practiceMarks=[]}
 else if(op==='soloMark'){if(practiceMarks.includes(n)){teach(n);return}if(n!==practice)message='Try another term.';else{if(!practiceMarks.includes(n)){practiceMarks.push(n);practiceCalls.push(n)}practice=practiceMarks.length===24?null:(practice+7)%24;message=wins(cards[0],practiceMarks,practiceCalls)?'Bingo! Explain a term in your own words.':'Correct. Here’s the next clue.';paint();turnSquare(op,n,true);return}}
 else if(op==='speak'){if(window.speechSynthesis){speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(tiles[s.board.tile][0]));return}message='Read the clue aloud from the screen.'}
 else{
  if(op==='random'){const left=terms.map((_,i)=>i).filter(i=>!s.board.called.includes(i));op='call';n=left[Math.floor(Math.random()*left.length)]}
  if((op==='reset'||op==='close')&&!confirm(op==='close'?'Close this session?':'Clear game scores and marks for this cohort?'))return;
  return sync(op,n)
 }
 paint()
});
if(cash)paint();
else if(soloDemo){s={state:'Solo',host:false};paint()}
else{
 if(standalone||window.isHost) $('.paper').innerHTML=cards.map((_,v)=>'<section><h1><i class="mark"></i> Playbook Bingo · '+(v+1)+'</h1>'+card(v,[],[],'none')+'</section>').join('')+'<section><h2>Facilitator • Bingo</h2><ol>'+terms.map(([t,c])=>'<li>'+c+' — '+t+'</li>').join('')+'</ol></section><h2>Quiz key</h2>'+tiles.map(([c,a],i)=>'<p>'+categories[Math.floor(i/5)]+' '+100*(i%5+1)+' • '+c+' — '+a+'</p>').join('')+'<section><h2>Lesson</h2>'+lesson.map(r=>'<p><b>'+r[0]+'</b> '+r[1]+' '+(r[5]||'')+'</p>').join('')+'</section>';
 if(standalone)revive();
 sync().then(()=>{if(s&&!s.host&&s.state!=='Closed')sync('join')});
 if(!standalone)setInterval(()=>{if(!document.hidden&&s&&s.state!=='Closed')sync()},1800);
}
