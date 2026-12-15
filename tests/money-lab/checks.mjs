import assert from 'node:assert/strict';
import {cards,deal,createRoom,act,view,wins} from '../../lib/money-lab/engine.mjs';
import {terms,tiles,categories} from '../../lib/money-lab/content.mjs';
import {resources} from '../../lib/money-lab/resources.mjs';
import {lesson,version} from '../../lib/money-lab/lesson.mjs';
const room=createRoom('A','F',Array.from({length:13},(_,i)=>'S'+i)),other=createRoom('B','G',['X']);
const go=(id,op,n)=>act(room,id,view(room,id).rev,op,n),host=(op,n)=>go('F',op,n);
assert.equal(new Set(cards.map(x=>x.join(','))).size,60);
for(const card of cards){
 assert.equal(card[12],-1);assert.equal(new Set(card).size,25);
 for(const line of [[0,1,2,3,4],[0,5,10,15,20],[0,6,12,18,24],[4,8,12,16,20]]){
  const ids=line.map(i=>card[i]).filter(v=>v!==-1);
  assert.ok(wins(card,ids,ids));assert.ok(!wins(card,ids,ids.slice(1)));
 }
}
assert.throws(()=>deal(61));
for(let i=0;i<30;i++){const set=deal(60);assert.equal(new Set(set.map(c=>c.join(','))).size,60);for(const c of set)assert.deepEqual([...c].sort((a,b)=>a-b),Array.from({length:25},(_,j)=>j-1))}
const counts=cards.map((_,i)=>[...room.people.values()].filter(p=>p.variant===i).length);
assert.ok(Math.max(...counts)-Math.min(...counts)<=1);
assert.throws(()=>view(room,'G'));assert.throws(()=>go('X','join'));assert.throws(()=>go('S0','start'));
assert.equal(room.version,other.version);assert.equal(room.version,version);
host('start');const prior=view(room,'F').rev;go('S0','join');go('S0','join');assert.equal(view(room,'F').rev,prior);
assert.throws(()=>go('S0','claim'));assert.throws(()=>go('S0','mark',1));
host('pick',12);host('open');const rev=view(room,'S1').rev;go('S0','buzz');assert.throws(()=>act(room,'S1',rev,'buzz'));assert.throws(()=>go('S1','buzz'));
host('miss');assert.equal(room.board.revealed,true);assert.throws(()=>go('S0','buzz'));assert.throws(()=>host('right'));
assert.deepEqual(room.board.scores,[-300,0]);assert.equal(room.board.turn,1);host('finish');assert.throws(()=>host('pick',12));
for(let i=0;i<25;i++)if(i!==12){host('pick',i);host('right');assert.equal(room.board.outcome.points,100*(1+i%5));host('finish')}
assert.equal(room.board.used.length,25);host('pause');assert.throws(()=>host('adjust',1));host('reset');assert.deepEqual(room.board.scores,[0,0]);assert.equal(other.state,'Lobby');
assert.equal(terms.length,24);assert.equal(tiles.length,25);assert.equal(categories.length,5);
for(const item of lesson)go('S0','advance',item[4]??0);
assert.throws(()=>go('S0','advance'));go('S0','handoff');go('S0','handoff');
const total=view(room,'F').counts;assert.equal(total.attendance,1);assert.equal(total.complete,1);assert.equal(total.handoff,1);
assert.equal(view(other,'G').counts.complete,0);
assert.deepEqual([300-50-75-60-40-25,20*12,72/5,2**27/100,2**30/100,20000-13000,16000-6000],[50,240,14.4,1342177.28,10737418.24,7000,10000]);
assert.ok(2**26/100<1000000);
const after=resources(Date.UTC(2028,0,1));
assert.ok(!after.includes('class_of_2027')&&!after.includes('apply-now'));assert.ok(after.includes('Check the program'));
assert.doesNotMatch(resources(),/<(input|form|textarea|iframe)\b/i);
host('close');assert.throws(()=>host('start'));
console.log('PASS 60 distinct layouts across 30 deals, 4 win patterns per card, false wins, stable membership, replay, buzzer race, grading, 25 tiles, pause/reset/close, lesson answers, isolation, events and expired cycles');

assert.throws(()=>createRoom("X","F",["Y"],"unknown-course"));
const {lessons,answers}=await import('../../lib/money-lab/teaching.mjs');
assert.equal(lessons.length,terms.length);
assert.equal(answers.length,terms.length);
assert.ok(lessons.every(([body,q],i)=>body.length>100&&q.endsWith('?')&&answers[i].length>15));
