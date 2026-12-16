import {tiles} from './content.mjs';
import {createHash, randomBytes,randomUUID} from 'node:crypto';
import {act,createRoom,view} from './engine.mjs';
import {version} from './lesson.mjs';
const digest=value=>createHash('sha256').update(value).digest('hex');
const pack=room=>({...room,events:[...room.events],people:[...room.people]});
const unpack=data=>({...data,events:new Set(data.events),people:new Map(data.people)});
const denied=()=>{throw Error('Unavailable')};
export function createSession(hostId,now=Date.now()){
 const id=randomUUID(),code=randomBytes(6).toString('hex').toUpperCase();
 const room=createRoom('Money Lab','host',Array.from({length:60},(_,i)=>'vacant-'+i));
 return {code,row:{id,host_id:hostId,code_digest:digest(code),join_until:new Date(now+900000).toISOString(),
 expires_at:new Date(now+7200000).toISOString(),revision:0,payload:pack(room)}};
}
export function codeDigest(code){
 if(typeof code!=='string'||!/^[A-F0-9]{12}$/.test(code))denied();
 return digest(code)
}
export function transition(row,userId,host,cmd,now=Date.now()){
 if(!row||!(Date.parse(row.expires_at)>now)||row.payload.version!==version||host!==(row.host_id===userId))denied();
 const room=unpack(row.payload);
 if(room.state==='Closed')denied();
 const key=host?'host':digest(row.id+'/'+userId);
 if(cmd.op==='enroll'){
  if(host||!(Date.parse(row.join_until)>now)||row.code_digest!==codeDigest(cmd.code))denied();
  if(!room.people.has(key)){
   const seats=[...room.people];
   const index=seats.findIndex(([name])=>name.startsWith('vacant-'));
   if(index<0)denied();
   seats[index][0]=key;room.people=new Map(seats);
  }
  act(room,key,view(room,key).rev,'join');
 }else if(cmd.op!=='read'){
  if(typeof cmd.rev!=='string'||!Number.isInteger(cmd.n))denied();
  act(room,key,cmd.rev,cmd.op,cmd.n);
 }
 const result=view(room,key);
 if(host)result.size=[...room.people.keys()].filter(name=>!name.startsWith('vacant-')).length;
 const answer=room.board.revealed?tiles[room.board.tile][1]:null;
 return {result:{...result,answer,id:row.id.slice(0,6).toUpperCase(),roomId:row.id},payload:pack(room)}
}
