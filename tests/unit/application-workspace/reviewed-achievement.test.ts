// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { POST } from "@/app/api/record/achievement-command/route";
import { expect,it,vi } from "vitest";

const current = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:current}));
const sql = (name:string) => readFileSync("supabase/migrations/"+name+".sql","utf8");
it("checks authority, consent, retries, RLS and removal in PostgreSQL",async()=>{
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
    await db.exec("grant select,insert,update on achievements,playbook_records to authenticated; set role anon;");
    await expect(save()).rejects.toThrow();
    await as(owner);
    await expect(save("Art",false)).rejects.toThrow();
    await expect(db.query("select public.create_achievement_with_evidence($1,$2,$3)",[key,owner,'{"title":"Bypass"}'])).rejects.toThrow();
    const first = (await save()).rows[0].receipt;
    expect(first.created).toBe(true);
    expect((await save()).rows[0].receipt).toEqual({...first,created:false});
    await expect(save("Changed")).rejects.toThrow();
    await expect(db.exec("insert into achievements(record_id,title) select id,'Bypass' from playbook_records")).rejects.toThrow();
    const read = async()=> (await db.query("select title from achievements")).rows;
    expect(await read()).toEqual([{title:"Art"}]);
    await as(other);
    expect(await read()).toEqual([]);
    expect((await db.query("update achievements set title='wrong' returning id")).rows).toEqual([]);
    await db.exec("reset role");
    expect((await db.query("select source,consent_at is not null as consent from private.achievement_command_receipts")).rows)
      .toEqual([{source:"record_review",consent:true}]);
    expect((await db.query("select verified from timeline_events")).rows).toEqual([{verified:false}]);
    for (const role of Object.keys(PLAYBOOK_ROLES)) {
      await db.exec("reset role;update profiles set role='"+role+"'");
      await as(owner);
      const allowed = ["scholar","scholar-athlete","transition-youth"].includes(role);
      const q = {select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:owner,is_active:true,role,onboarding_completed:true}})};
      const rpc = vi.fn(async()=>({data:(await save()).rows[0].receipt,error:null}));
      current.mockResolvedValue({user:{id:owner},supabase:{from:()=>q,rpc}});
      const result = await POST(new Request("https://example.org/api/record/achievement-command",{
        method:"POST",headers:{"x-record-owner":owner,"Content-Type":"application/json"},
        body:JSON.stringify({requestId:key,consent:true,proposed:{title:"Art",category:"creative",
          evidenceUrl:"",description:"",reflection:"",evidenceTitle:""}}),
      }));
      expect(result.status,role).toBe(allowed ? 200 : 403);
      expect(await read(),role).toEqual(allowed ? [{title:"Art"}] : []);
      if (!allowed) {
        expect(rpc).not.toHaveBeenCalled();
        await expect(save()).rejects.toThrow();
      }
    }
    await db.exec("reset role;update profiles set role='scholar';update playbook_records set status='archived'");
    await as(owner);
    expect(await read()).toEqual([]);
    await expect(save()).rejects.toThrow();
  } finally {await db.close();}
},30000);
