// @vitest-environment node
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect,it } from "vitest";

const sql = (name:string) => readFileSync("supabase/migrations/"+name+".sql","utf8");
it("allows only an independently scoped issuer, preserves withdrawals and rejects changed evidence",async()=>{
  const db=new PGlite();
  const [owner,issuer,other,record,achievement,evidence,scope,second] =
    Array.from({length:8},()=>crypto.randomUUID());
  const as=(id:string)=>db.exec("reset role;set test.uid='"+id+"';set role authenticated;");
  const decide=(approve:boolean,key=scope)=>db.query("select public.decide_record_evidence($1,$2)",[key,approve]);
  const active=async()=> (await db.query("select * from public.current_record_evidence()")).rows;
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;create schema private;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table profiles(id uuid primary key,role text,profile_mode text,onboarding_completed boolean default true,is_active boolean default true);
      insert into profiles(id,role) values ('${owner}','scholar'),('${issuer}','mentor'),('${other}','mentor');`);
    await db.exec(sql("20260701_playbook_graph").replace("create extension if not exists pgcrypto;",""));
    const helper=sql("202608160022_application_workspace_authority_hardening").split("create or replace function private.current_user_is_onboarded_learner()")[1].split("$$;")[0];
    await db.exec("create or replace function private.current_user_is_onboarded_learner()"+helper+"$$;");
    for(const file of ["20261214080000_record_summary_command","20261214160000_record_claim_profile_retention",
      "20261214200000_record_evidence_authority"]) await db.exec(sql(file));
    await db.exec(sql("20261214210000_current_achievement_evidence"));
    await db.exec(sql("20261214231000_assigned_record_decisions"));
    await db.exec(sql("20261226162000_active_record_issuer"));
    const assignments=async()=> (await db.query<Record<string,unknown>>("select * from public.assigned_record_decisions()")).rows;
    const check=async()=> (await db.query("select title from public.current_achievement_evidence($1)",[achievement])).rows;
    await db.exec(`insert into playbook_records(id,profile_id) values ('${record}','${owner}');
      insert into achievements(id,record_id,title) values ('${achievement}','${record}','Art');
      insert into evidence(id,achievement_id,title) values ('${evidence}','${achievement}','Exhibit');
      insert into verifications(achievement_id,status,verified_by) values ('${achievement}','verified','${issuer}');
      insert into private.record_issuer_scopes(id,issuer,evidence_id,evidence_revision,achievement_revision,expires_at)
        select k,'${issuer}',e.id,e.updated_at,a.updated_at,now()+interval '1 hour'
        from evidence e join achievements a on a.id=e.achievement_id,
        unnest(array['${scope}'::uuid,'${second}'::uuid]) k;
      grant select,insert,update,delete on verifications,evidence,achievements,playbook_records to authenticated;
      set role anon;`);
    await expect(assignments()).rejects.toThrow();
    await expect(decide(true)).rejects.toThrow();
    await as(owner);
    expect(await assignments()).toEqual([]);
    expect(await active()).toEqual([]);
    expect(await check()).toEqual([]);
    await expect(db.exec("update evidence set verified=true")).rejects.toThrow();
    await expect(db.query("insert into verifications(achievement_id,status) values($1,'verified')",[achievement])).rejects.toThrow();
    await expect(db.exec("select * from private.record_issuer_scopes")).rejects.toThrow();
    await expect(decide(true)).rejects.toThrow();
    await as(other);
    expect(await assignments()).toEqual([]);
    expect(await check()).toEqual([]);
    await expect(decide(true)).rejects.toThrow();
    await as(issuer);
    const pending=await assignments();
    expect(pending).toHaveLength(2);
    expect(Object.keys(pending[0]).sort()).toEqual(["achievement_title","evidence_title","expires_at","issued","scope_id"]);
    const setActive=async(value:boolean|null)=>{
      await db.exec("reset role");
      await db.query("update profiles set is_active=$1 where id=$2",[value,issuer]);
      await as(issuer);
    };
    for(const flag of [false,null]){
      await setActive(flag);
      await expect(assignments()).rejects.toMatchObject({code:"42501"});
      await expect(decide(true)).rejects.toMatchObject({code:"42501"});
    }
    await setActive(true);
    expect((await assignments()).every(row=>row.issued===false)).toBe(true);
    const issued=await decide(true);
    await setActive(false);
    await expect(decide(false)).rejects.toMatchObject({code:"42501"});
    await expect(db.query("select private.decide_record_evidence($1,false)",[scope]))
      .rejects.toMatchObject({code:"42501"});
    await setActive(true);
    expect(await assignments()).toContainEqual(expect.objectContaining({scope_id:scope,issued:true}));
    expect((await decide(true)).rows).toEqual(issued.rows);
    expect(await active()).toEqual([]);
    expect(await check()).toEqual([]);
    await as(owner);
    expect(await active()).toHaveLength(1);
    expect(await check()).toEqual([{title:"Exhibit"}]);
    await as(other);
    expect(await check()).toEqual([]);
    for(const role of Object.keys(PLAYBOOK_ROLES)){
      await db.exec("reset role");
      await db.query("update profiles set role=$1 where id=$2",[role,owner]);
      await as(owner);
      const count=["scholar","scholar-athlete","transition-youth"].includes(role)?1:0;
      expect(await check(),role).toHaveLength(count);
      expect((await db.query("select id from playbook_records")).rows,role).toHaveLength(count);
      expect((await db.query("select id from evidence")).rows,role).toHaveLength(count);
    }
    await db.exec("reset role");
    await db.query("update profiles set role='scholar' where id=$1",[owner]);
    await as(issuer);
    await decide(false);
    expect(await assignments()).toHaveLength(1);
    await expect(decide(true)).rejects.toThrow();
    await as(owner);
    expect(await active()).toEqual([]);
    expect(await check()).toEqual([]);
    await as(issuer);
    await decide(true,second);
    await as(owner);
    expect(await active()).toHaveLength(1);
    expect(await check()).toEqual([{title:"Exhibit"}]);
    await db.exec("update evidence set title='Revised'");
    expect(await active()).toEqual([]);
    expect(await check()).toEqual([]);
    await db.exec("reset role");
    await as(issuer);
    expect(await assignments()).toHaveLength(0);
    await db.exec("reset role");
    expect((await db.query("select * from private.record_claim_events where event_kind='withdrawn'")).rows).toHaveLength(1);
  } finally {await db.close();}
},30000);
