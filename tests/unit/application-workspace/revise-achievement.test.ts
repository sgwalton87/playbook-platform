// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

import { PATCH } from "@/app/api/record/achievements/route";
import { expect,it,vi } from "vitest";

const current = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:current}));
const sql = (name:string) => readFileSync("supabase/migrations/"+name+".sql","utf8");
it("serializes revisions, limits replays and hides removed achievements",async()=>{
  const db = new PGlite();
  const [owner,other,key] = [crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
  const as = (id:string) => db.exec("reset role; set test.uid='"+id+"'; set role authenticated;");
  const save = (title="Art",consent=true) => db.query<{receipt:{created:boolean;achievementId:string}}>(
    "select public.save_reviewed_achievement($1,$2,$3) receipt",[key,JSON.stringify({title,category:"creative"}),consent]);
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;create schema private;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table profiles(id uuid primary key,role text,profile_mode text,onboarding_completed boolean default true);
      insert into profiles(id,role) values ('${owner}','scholar'),('${other}','scholar');`);
    await db.exec(sql("20260701_playbook_graph").replace("create extension if not exists pgcrypto;",""));
    const helper = sql("202608160022_application_workspace_authority_hardening").split("create or replace function private.current_user_is_onboarded_learner()")[1].split("$$;")[0];
    await db.exec("create or replace function private.current_user_is_onboarded_learner()"+helper+"$$;");
    await db.exec(sql("20261021023624_achievement_atomic_command"));
    await db.exec(sql("20261214080000_record_summary_command"));
    await db.exec(sql("20261214190000_reviewed_achievement"));
    await db.exec(sql("20261214220000_revise_achievement"));
    await db.exec("grant select,insert,update,delete on achievements,playbook_records,timeline_events to authenticated;");
    await as(owner);
    const id=(await save()).rows[0].receipt.achievementId;
    const version=async()=>(await db.query<{revision:string}>("select updated_at::text revision from achievements")).rows[0].revision;
    const revision=await version();
    const requestId=crypto.randomUUID();
    const change=(request:string,expected=revision,title:string|null="Music",consent=true)=>
      db.query("select public.revise_achievement($1,$2,$3,$4,$5,$6,$7)",[request,id,expected,title===null,title,title===null?null:"Solo",consent]);
    await as(other);
    await expect(change(requestId)).rejects.toThrow();
    await as(owner);
    await expect(change(requestId,revision,"Art",false)).rejects.toThrow();
    expect((await db.query("update achievements set title='Bypass' returning id")).rows).toEqual([]);
    expect((await db.query("delete from achievements returning id")).rows).toEqual([]);
    const races=await Promise.allSettled([change(requestId),change(crypto.randomUUID(),revision,"Stale")]);
    expect(races.map(r=>r.status)).toEqual(["fulfilled","rejected"]);
    await change(requestId);
    await expect(change(requestId,revision,"Conflict")).rejects.toThrow();
    expect((await db.query("select title from timeline_events")).rows).toEqual([{title:"Music"}]);
    const next=await version();
    const removeKey=crypto.randomUUID();
    await change(removeKey,next,null);
    await change(removeKey,next,null);
    for (const table of ["achievements","timeline_events"]) expect((await db.query("select * from "+table)).rows).toEqual([]);
    await db.exec("reset role");
    expect((await db.query("select action from private.achievement_revision_receipts order by consent_at")).rows)
      .toEqual([{action:"edit"},{action:"remove"}]);
    expect((await db.query("select count(*)::int n from achievements where deleted_at is not null")).rows).toEqual([{n:1}]);
  } finally {await db.close();}
},30000);

it("rejects account switches, unexpected fields, unconfirmed changes and stale updates",async()=>{
  const owner=crypto.randomUUID();
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:owner,is_active:true,role:"scholar",onboarding_completed:true}})};
  const rpc=vi.fn().mockResolvedValue({error:{code:"P0001"}});
  current.mockResolvedValue({user:{id:owner},supabase:{from:()=>q,rpc}});
  const send=(extra:object={},account=owner)=>PATCH(new Request("https://example.org/api/record/achievements",{
    method:"PATCH",headers:{"x-record-owner":account,"Content-Type":"application/json"},
    body:JSON.stringify({id:crypto.randomUUID(),requestId:crypto.randomUUID(),revision:new Date().toISOString(),
      consent:true,remove:false,title:"Title",description:"",...extra}),
  }));
  expect((await send({},"other")).status).toBe(403);
  for(const extra of [{consent:false},{verified:true},{remove:true},{title:" "}]) expect((await send(extra)).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  expect((await send()).status).toBe(409);
  rpc.mockResolvedValue({data:true});
  expect((await send()).status).toBe(200);
});
