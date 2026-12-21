import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createSession,transition} from '../../lib/money-lab/session.mjs';
const db=new PGlite();
await db.exec('create schema auth;create table auth.users(id uuid primary key); create role authenticated;create role anon;create role service_role bypassrls;');
await db.exec(readFileSync('supabase/migrations/20261215010000_money_lab_rooms.sql','utf8'));
const host=crypto.randomUUID(),now=Date.now();
const {row,code}=createSession(host,now);
await db.query('insert into auth.users values($1)',[host]);
await db.exec(`create table profiles(id uuid,role text,is_active boolean);
 create function auth.uid() returns uuid language sql as $$ select '${host}'::uuid $$;
 insert into profiles values ('${host}','admin',true);
 insert into money_lab_access(digest) values(sha256(convert_to(repeat('a',64),'UTF8')));
 set role authenticated;`);
const rpc=async(op,item,secret='a'.repeat(64))=>(await db.query('select money_lab_store($1,$2,$3) as result',[secret,op,item])).rows[0].result;
await assert.rejects(rpc('create',row,'wrong'));
assert.equal(await rpc('create',row),true);
// Exercise the original migration first. Preserve a real room across the upgrade.
await db.exec('reset role');
await db.exec(readFileSync('supabase/migrations/20261221013500_money_lab_active_profile.sql','utf8'));
const activate = async value => {
  await db.exec('reset role');
  await db.query('update profiles set is_active=$1 where id=$2',[value,host]);
  await db.exec('set role authenticated');
};
for (const value of [null,false]) {
  await activate(value);
  for (const [op,item] of [['read',{id:row.id}],['save',row],['close',row],['create',createSession(host).row]]) {
    await assert.rejects(rpc(op,item),{code:'42501'});
  }
}
await activate(true);
assert.equal((await rpc('read',{id:row.id})).revision,0);
assert.equal(await rpc('create',createSession(host).row),true);
assert.equal((await rpc('read',{code_digest:row.code_digest})).id,row.id);
await assert.rejects(rpc('read',{id:row.id},'wrong'));
const learner=crypto.randomUUID(),enroll={op:'enroll',code};
const first=transition(row,learner,false,enroll);
assert.equal(first.result.person.alias,'Seat 1');
assert.ok(!JSON.stringify(first).includes(learner));
assert.throws(()=>transition(row,'x',false,enroll,now+901000));
assert.throws(()=>transition(row,learner,false,{op:'read'}));
assert.throws(()=>transition(row,host,true,{op:'read'},now+7200001));
assert.throws(()=>transition(row,learner,true,{op:'read'}));
const write=()=>rpc('save',{id:row.id,revision:0,payload:first.payload,enroll:true});
assert.equal(await write(),true);assert.equal(await write(),false);
assert.equal(await rpc('close',{id:row.id,revision:1}),true);
assert.equal(await rpc('read',{id:row.id}),null);
row.payload=first.payload;
assert.equal(transition(row,learner,false,enroll).result.person.variant,first.result.person.variant);
assert.throws(()=>transition(row,learner,false,{op:'start',n:0,rev:first.result.rev}));
for(let i=1;i<60;i++)row.payload=transition(row,'test'+i,false,enroll).payload;
assert.throws(()=>transition(row,'test60',false,enroll));
for(const role of ['anon','authenticated']){
 await db.exec('set role '+role);
 await assert.rejects(db.query('select * from money_lab_rooms'),/permission denied/);
 await assert.rejects(db.query('delete from money_lab_rooms'),/permission denied/);
}
await db.close();
console.log('PASS PostgreSQL migration, grants, compare-and-swap, isolation, expiry, stable seats and capacity');
