import {lesson,version,course} from './lesson.mjs';
export const teams=['Comets','Orbits'];
const range=n=>Array.from({length:n},(_,i)=>i);
// Allocate without replacement. Keep the layout with the seat through rejoin.
export function deal(count){
 if(!Number.isInteger(count)||count<1||count>60)throw Error('Invalid capacity');
 const layouts=new Map();
 while(layouts.size<count){
  const card=shuffled(24);card.splice(12,0,-1);
  layouts.set(card.join(','),card);
 }
 return [...layouts.values()]
}
export const cards=deal(60);
const lines=[...range(5).flatMap(i=>[range(5).map(j=>5*i+j),range(5).map(j=>i+5*j)]),[0,6,12,18,24],[4,8,12,16,20]];
export function wins(card,marks,called){
 return lines.some(line=>line.every(i=>card[i]===-1||(marks.includes(card[i])&&called.includes(card[i]))))
}
function shuffled(count){
 const ids=range(count);
 for(let i=count-1;i>0;i--){
  let x;do{x=crypto.getRandomValues(new Uint32Array(1))[0]}while(x>=Math.floor(2**32/(i+1))*(i+1))
  const j=x%(i+1);[ids[i],ids[j]]=[ids[j],ids[i]];
 }
 return ids
}
function board(){return {screen:0,outcome:null,called:[],used:[],scores:[0,0],turn:0,tile:null,buzz:null,tried:[],revealed:false,open:false,winners:[],claims:[]}}
export function createRoom(id,owner,roster,slug=course){
 if(slug!==course)throw Error("No approved template for this course");
 if(!roster.length||new Set([owner,...roster]).size!==roster.length+1)throw Error("Invalid roster");
 const assignments=deal(roster.length);
 return {id,owner,slug,version,rev:0,state:'Lobby',step:0,board:board(),events:new Set(),people:new Map(roster.map((key,i)=>[key,{alias:'Seat '+(i+1),team:i%2,variant:i,layout:assignments[i],marks:[],step:0,seq:0}]))}
}
export function view(room,actor){
 const host=actor===room.owner,person=room.people.get(actor);
 if(!host&&!person)throw Error('Access denied');
 const {id,state,step,rev,version,slug,board:b}=room;
 const counts={};
 for(const t of ['attendance','start','complete','bingo','quiz','next','handoff'])counts[t]=[...room.events].filter(k=>k.startsWith(t+'/')).length;
 return {id,state,step,rev:rev+":"+(person?.seq??0),version,slug,host,person:person?{...person,layout:[...person.layout],marks:[...person.marks]}:null,board:structuredClone(b),
   ...(host?{counts,size:room.people.size}:{})};
}
export function act(room,actor,rev,op,n=0){
 const me=room.people.get(actor),host=actor===room.owner,b=room.board;
 const check=condition=>{if(!condition)throw Error('Unavailable action')};
 check((host||me)&&Number.isInteger(n)&&rev===room.rev+":"+(me?.seq??0)&&room.state!=='Closed');
 const valid=max=>n>=0&&n<max;
 const event=t=>room.events.add(t+'/'+actor);
 const live=room.state==='Live';
 if(host){
  switch(op){
   case 'start':check(room.state==='Lobby'||room.state==='Paused');room.state='Live';break;
   case 'pause':check(live);room.state='Paused';break;
   case 'close':room.state='Closed';break;
   case 'reset':check(room.state==='Paused');room.board=board();for(const p of room.people.values())p.marks=[];break;
   case 'screen':check(live&&valid(5));b.screen=n;break;
   case 'step':check(live&&valid(lesson.length));room.step=n;break;
   case 'call':check(live&&valid(24)&&!b.called.includes(n));b.called.push(n);break;
   case 'confirm':{
    const p=[...room.people.values()][n];check(live&&p&&b.claims.includes(p.alias)&&wins(p.layout,p.marks,b.called));
    b.claims=b.claims.filter(a=>a!==p.alias);b.winners.push(p.alias);break;
   }
   case 'pick':check(live&&valid(25)&&b.tile===null&&!b.used.includes(n));b.tile=n;b.outcome=null;b.revealed=false;b.open=false;b.tried=[];break;
   case 'open':check(live&&b.tile!==null&&!b.revealed&&b.buzz===null&&b.tried.length<2);b.open=true;break;
   case 'manual':check(live&&b.open&&valid(2)&&!b.tried.includes(n));b.buzz=n;b.open=false;break;
   case 'right':case 'miss':{
    check(live&&b.tile!==null&&!b.revealed&&!b.open);
    const team=b.buzz??b.turn;
    const points=(op==='right'?1:-1)*100*(1+b.tile%5);
    b.scores[team]+=points;
    b.outcome={team,points};
    b.turn=op==='right'?team:1-team;
    b.revealed=true;b.buzz=null;
    break;
   }
   case 'finish':check(live&&b.revealed&&b.tile!==null);b.used.push(b.tile);b.tile=null;b.outcome=null;b.revealed=false;b.tried=[];break;
   case 'adjust':check(live&&valid(4));b.scores[Math.floor(n/2)]+=n%2?100:-100;break;
   default:check(false)
  }
 }else{
  switch(op){
   case 'join':event('attendance');break;
   case 'advance':{
    const item=lesson[me.step];check(item&&n===(item[4]??0));event('start');me.step++;
    if(me.step===lesson.length)event('complete');break;
   }
   case 'next':case 'handoff':event(op);break;
   case 'mark':check(live&&valid(24)&&b.called.includes(n)&&!b.claims.includes(me.alias)&&!b.winners.includes(me.alias));
    me.marks=me.marks.includes(n)?me.marks.filter(i=>i!==n):[...me.marks,n];event('bingo');break;
   case 'claim':check(live&&wins(me.layout,me.marks,b.called)&&!b.claims.includes(me.alias)&&!b.winners.includes(me.alias));b.claims.push(me.alias);break;
   case 'buzz':check(live&&b.open&&!b.tried.includes(me.team));b.buzz=me.team;b.open=false;event('quiz');break;
   default:check(false)
  }
 }
 if(host||op==="buzz")room.rev++;else me.seq++;return view(room,actor)
}
