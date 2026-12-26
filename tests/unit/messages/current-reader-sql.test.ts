// @vitest-environment node
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {afterAll,afterEach,beforeAll,beforeEach,expect,it} from "vitest";
const db=new PGlite();
const read=(file:string)=>readFileSync("supabase/migrations/"+file+".sql","utf8");
const history=read("20261217223400_m27_group_history_reopen");
const consent=read("20261217225900_m27_supervised_group_consent");
const receipt="public.get_governed_message_read_receipts";
function fn(sql:string,name:string){
  const index=sql.indexOf("function "+name+"(");
  const start=sql.lastIndexOf("create ",index);
  const end=sql.indexOf("$$;",index);
  if(index<0 || start<0 || end<0) throw new Error("Missing function "+name);
  return sql.slice(start,end+3);
}
const [sender,reader,guardian,room,group,caseId,otherCase,msg,relationship,another]=
  Array.from({length:10},(_,i)=>"11111111-1111-4111-8111-11111111111"+i);
beforeAll(async()=>{
  // No external connections. Minimal parents and fixture identity. Block and
  // membership predicates below substitute only for unrelated dependencies.
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('fixture.uid')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    create table auth.users(id uuid primary key,email text);
    create table public.profiles(id uuid primary key);
    create table public.groups(id uuid primary key);
    create table public.group_members(group_id uuid,profile_id uuid);
    create table public.user_connections(user_id uuid,connected_user_id uuid);
    create table public.support_relationships(id uuid,scholar_id uuid,supporter_id uuid,supporter_email text,status text,ended_at timestamptz,permissions jsonb);
    create table public.pbos_conversations(id uuid,group_id uuid,conversation_kind text,status text,scholar_id uuid,relationship_id uuid,network_peer_a_id uuid,network_peer_b_id uuid);
    create table public.pbos_messages(id uuid,conversation_id uuid,sender_id uuid,created_at timestamptz,group_recorded_at timestamptz);
    create table public.pbos_conversation_participants(conversation_id uuid,user_id uuid,role text,last_read_at timestamptz,primary key(conversation_id,user_id));
    create table private.group_message_block_intervals(id uuid,blocker_id uuid,blocked_user_id uuid,started_at timestamptz,ended_at timestamptz);
    create table private.group_message_history_reopens(viewer_id uuid,conversation_id uuid,interval_id uuid);
    create table private.blocked(subject uuid);
    create function private.user_block_exists(a uuid,b uuid) returns boolean language sql stable as $$
      select exists(select from private.blocked where subject in (a,b)) $$;
    create function private.is_group_member(g uuid) returns boolean language sql stable as $$
      select exists(select from public.group_members where group_id=g and profile_id=auth.uid()) $$;
    insert into auth.users values ('${sender}','sender@example.invalid'),('${reader}','reader@example.invalid'),('${guardian}','guardian@example.invalid'),('${another}','another@example.invalid');
    insert into public.profiles select id from auth.users;
    insert into public.groups values ('${group}');
    insert into public.group_members values ('${group}','${sender}'),('${group}','${reader}');
    insert into public.pbos_conversations(id,group_id,conversation_kind,status) values ('${room}','${group}','group','ACTIVE');
    insert into public.pbos_messages values ('${msg}','${room}','${sender}',now()-interval '1 hour',null);
  `);
  await db.exec(consent.slice(0,consent.indexOf("create function private.is_supervised_group_participant")));
  for(const name of ["is_supervised_group_participant","supervised_group_deadline","supervised_group_allows",
    "pbos_user_has_active_conversation_access","pbos_group_author_visible"]) await db.exec(fn(consent,"private."+name));
  await db.exec(fn(history,"private.pbos_group_message_visible"));
  await db.exec(read("202608180098_messaging_read_receipts_authority"));
  await db.exec(fn(history,receipt));
  await db.exec(read("20261226191000_messaging_current_reader_consent"));
},30000);
afterAll(async()=>{await db.close();});
async function actor(id:string){
  await db.query("select set_config('fixture.uid',$1,true)",[id]);
  await db.exec("set local role authenticated");
}
async function count(){
  await actor(sender);
  const result=await db.query<{message_id:string;read_count:number}>(`select message_id,read_count::int from public.get_governed_message_read_receipts($1)`,[room]);
  await db.exec("reset role");
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].message_id).toBe(msg);
  return result.rows[0].read_count;
}
beforeEach(async()=>{
  await db.exec("begin");
  await actor(reader);
  await db.query("select public.mark_governed_conversation_read($1)",[room]);
  await db.exec("reset role");
});
afterEach(async()=>{await db.exec("rollback");});
async function supervise(){
  await db.exec(`
    insert into private.supervised_group_programs values ('${group}','US-CA','M27-v1',now()+interval '3 days');
    insert into private.supervised_group_age_reviews(case_id,group_id,subject_id,band,guardian_id,guardian_until,verified_until) values
      ('${caseId}','${group}','${reader}','minor','${guardian}',now()+interval '1 day',now()+interval '2 days'),
      ('${otherCase}','${group}','${sender}','adult',null,null,now()+interval '2 days');
    insert into private.supervised_group_adults values ('${group}','${sender}');
    insert into private.supervised_group_choices values
      ('${caseId}','contact',now(),now()),('${otherCase}','contact',now(),null);
  `);
}
it.each([
  "update private.supervised_group_choices set guardian_granted_at=null where guardian_granted_at is not null",
  "update private.supervised_group_choices set scholar_opted_at=null where guardian_granted_at is not null",
  "update private.supervised_group_age_reviews set revoked_at=now() where band='minor'",
  "update private.supervised_group_age_reviews set guardian_until=now() where band='minor'",
  "update private.supervised_group_choices set scholar_opted_at=now()-interval '13 months' where guardian_granted_at is not null",
])("excludes a retained group reader after authority ends %#",async sql=>{
  await supervise();
  expect(await count()).toBe(1);
  await db.exec(sql);
  expect(await count()).toBe(0);
  await actor(reader);
  await expect(db.query("select public.mark_governed_conversation_read($1)",[room])).rejects.toMatchObject({code:"42501"});
});
it("preserves the group block and historical visibility rules",async()=>{
  await supervise();
  await db.query("insert into private.blocked values ($1)",[reader]);
  expect(await count()).toBe(0);
  await db.exec("truncate private.blocked");
  await db.query("insert into private.group_message_block_intervals values ($1,$2,$3,now()-interval '10 minutes',now())",[another,reader,sender]);
  expect(await count()).toBe(0);
  await db.query("insert into private.group_message_history_reopens values ($1,$2,$3)",[reader,room,another]);
  expect(await count()).toBe(1);
});
it("stops counting disconnected Network peers",async()=>{
  await db.query("update public.pbos_conversations set conversation_kind='network',network_peer_a_id=$1,network_peer_b_id=$2",[sender,reader]);
  await db.query("insert into public.user_connections values ($1,$2)",[reader,sender]);
  expect(await count()).toBe(1);
  await db.exec("truncate public.user_connections");
  await actor(sender);
  await expect(db.query("select * from public.get_governed_message_read_receipts($1)",[room])).rejects.toMatchObject({code:"42501"});
});
it("uses an email match only until a supporter has been explicitly linked",async()=>{
  await db.query("update public.pbos_conversations set conversation_kind='support',scholar_id=$1,relationship_id=$2",[sender,relationship]);
  await db.query(`insert into public.support_relationships values ($1,$2,null,'reader@example.invalid','active',null,'["messaging"]')`,[relationship,sender]);
  expect(await count()).toBe(1);
  await db.query("update public.support_relationships set supporter_id=$1",[another]);
  expect(await count()).toBe(0);
});
it("preserves authenticated-only execution",async()=>{
  const result=await db.query("select has_function_privilege('anon','public.get_governed_message_read_receipts(uuid)','execute') as allowed");
  expect(result.rows).toEqual([{allowed:false}]);
});
