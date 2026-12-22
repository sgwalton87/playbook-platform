// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {authorizeMessagingRelationship} from "@/lib/pbos/governed-messaging";

it("does not fall back to email for a relationship bound to another account",()=>{
  expect(()=>authorizeMessagingRelationship({actorId:"other",actorEmail:"same@example.org",approvalId:"test",
    relationship:{id:"r",scholarId:"owner",supporterId:"bound",supporterEmail:"same@example.org",
      status:"active",permissions:["support_tasks"]}})).toThrow(/active permission/);
});

it("withdraws delegated access on the next request and preserves independent group and network access",async()=>{
  const db=new PGlite();
  const [owner,helper,other,rel,chat]=Array.from({length:5},()=>crypto.randomUUID());
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema private; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select '{"email":"same@example.org"}'::jsonb$$;
      create table support_relationships(id uuid,scholar_id uuid,supporter_id uuid,supporter_email text,status text,ended_at timestamptz,permissions jsonb);
      create table pbos_conversations(id uuid,conversation_kind text,scholar_id uuid,relationship_id uuid,status text,created_by uuid,network_peer_a_id uuid,network_peer_b_id uuid,group_id uuid);
      create table application_support_requests(support_relationship_id uuid,scholar_id uuid);
      create table user_connections(user_id uuid,connected_user_id uuid);
      create table group_members(group_id uuid,profile_id uuid);
      insert into support_relationships values('${rel}','${owner}','${helper}','same@example.org','active',null,'["support_tasks"]');
      insert into application_support_requests values('${rel}','${owner}');
      insert into pbos_conversations values('${chat}','support','${owner}','${rel}','ACTIVE','${owner}');
      insert into user_connections values('${owner}','${helper}');
      insert into group_members values('${rel}','${helper}');
      insert into pbos_conversations(id,conversation_kind,status,network_peer_a_id,network_peer_b_id,group_id)
        values(gen_random_uuid(),'network','ACTIVE','${owner}','${helper}',null),(gen_random_uuid(),'group','ACTIVE',null,null,'${rel}');
      alter table pbos_conversations enable row level security;
      alter table application_support_requests enable row level security;
      create policy "Governed actors create conversations" on pbos_conversations for insert to authenticated with check(false);
      create policy "Authorized supporters view application support requests" on application_support_requests for select to authenticated using(false);
      grant usage on schema auth,private to authenticated;
      grant select on support_relationships,pbos_conversations,application_support_requests to authenticated;
      grant insert on pbos_conversations to authenticated;
    `);
    await db.exec(readFileSync("supabase/migrations/20261215001000_current_support_access.sql","utf8"));
    await db.exec(`create policy inbox on pbos_conversations for select to authenticated
      using (private.pbos_user_has_active_conversation_access(id,auth.uid()))`);
    const actor=async(id:string)=>db.exec(`reset role; set test.actor='${id}'; set role authenticated`);
    const check=async (expected:string[],requests:number)=>{
      expect((await db.query("select conversation_kind from pbos_conversations order by 1")).rows)
        .toEqual(expected.map(conversation_kind=>({conversation_kind})));
      expect((await db.query("select * from application_support_requests")).rows).toHaveLength(requests);
    };
    await actor(other); await check([],0);
    await actor(owner); await check(["network","support"],0);
    await actor(helper); await check(["group","network","support"],1);
    await db.exec(`reset role; update support_relationships set permissions='["messaging"]'; set role authenticated`);
    await check(["group","network","support"],0);
    await expect(db.exec(`insert into pbos_conversations values(gen_random_uuid(),'support','${owner}','${rel}','ACTIVE','${helper}')`)).rejects.toThrow(/row-level security/);
    for(const change of ["ended_at=now()","permissions='[]'","status='ended'"]){
      await db.exec(`reset role; update support_relationships set status='active',ended_at=null,permissions='["support_tasks"]';
        update support_relationships set ${change}; set role authenticated;`);
      await check(["group","network"],0);
      await expect(db.exec(`insert into pbos_conversations values(gen_random_uuid(),'support','${owner}','${rel}','ACTIVE','${helper}')`)).rejects.toThrow(/row-level security/);
    }
  } finally {await db.close();}
},20000);
