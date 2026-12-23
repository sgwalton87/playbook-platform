// @vitest-environment node
import { beforeAll, afterAll, expect, test, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { ownerQuery, reconcile } from "./export-reconciliation.mjs";
import { GET as full } from "@/app/api/record/export/route";
import { GET as learning } from "@/app/api/record/learning/route";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({requireUser:auth}));
vi.mock("@/lib/auth/learner-authority", () => ({requireLearnerAuthority:async()=>true}));

const ids = [1,2].map(i=>"00000000-0000-4000-8000-00000000000"+i);
let db;
beforeAll(async()=>{
  db = new PGlite();
  await db.exec(`
    create role authenticated;
    create table playbook_records(id text, profile_id text, summary text, status text, deleted_at text, updated_at text);
    create table achievements(id text,record_id text,title text,category text,description text,created_at text,deleted_at text);
    create table student_activities(id text,student_id text,activity_name text,total_hours numeric);
    create table ag_progress(id text,user_id text,subject text,years_completed numeric,years_required numeric);
    create table learning_credentials(id text,user_id text,credential_name text,issued_at text,course_slug text);
    create table achievement_badges(id text,user_id text,badge_name text,badge_key text,source_id text);
    grant select on all tables in schema public to authenticated;
    alter table learning_credentials enable row level security;
    alter table achievement_badges enable row level security;
    create policy fixture_owner on learning_credentials for select to authenticated using(user_id=current_setting('fixture.owner'));
    create policy fixture_owner on achievement_badges for select to authenticated using(user_id=current_setting('fixture.owner'));
  `);
  await db.exec(readFileSync("supabase/migrations/20261222031500_learning_credential_visibility.sql","utf8"));
  for (const id of ids) {
    await db.exec(`
      insert into playbook_records values ('${id}','${id}','summary-${id}','active',null,'1'),('old-${id}','${id}','past','archived',null,'0');
      insert into achievements values ('old-${id}','old-${id}','archived',null,null,null,null),('removed-${id}','${id}','removed',null,null,null,'1');
      insert into achievements select '${id}'||i,'${id}','Award','service',null,'2026-01-01',null from generate_series(1,101) i;
      insert into student_activities select '${id}'||i,'${id}',' Activity ',i/2.0 from generate_series(1,101) i;
      insert into ag_progress select '${id}'||i,'${id}',' Math ',i,2 from generate_series(1,101) i;
      insert into learning_credentials select '${id}'||i,'${id}','Course',null,'slug-'||i,null from generate_series(1,101) i;
      insert into achievement_badges select '${id}'||i,'${id}','Badge','course-complete','slug-'||i from generate_series(1,101) i;
      insert into learning_credentials values ('withdrawn-${id}','${id}','Course',null,'old',now());
      insert into achievement_badges values ('withdrawn-${id}','${id}','Badge','course-complete','old');
    `);
  }
},30000);
afterAll(async()=>{await db?.close();});

// Minimal query adapter for the real GET handlers. No server, network or live identities.
function client(tx, absent) {
  return {
    rpc:async name=>({data:absent && name==="record_activity_store_absent"}),
    from(table) {
      let fields, order=" ", limit;
      const clauses=[], values=[];
      const filter=(key, op, val)=>{
        values.push(val);
        clauses.push(key+op+"$"+values.length);
        return q;
      };
      const q={
        select(x){fields=x;return q;},
        eq:(k,v)=>filter(k,"=",v),gt:(k,v)=>filter(k,">",v),
        is(k,v){expect(v).toBeNull();clauses.push(k+" is null");return q;},
        order(k){order=" order by "+k;return q;},limit(n){limit=n;return q;},
        then(resolve,reject){
          if(absent && table==="student_activities")return resolve({error:{code:"PGRST205"}});
          tx.query(`select ${fields} from ${table} where ${clauses.join(" and ")}${order} limit ${limit}`,values)
            .then(r=>resolve({data:r.rows}),reject);
        }
      };
      return q;
    }
  };
}

async function compare(path,id,absent=false) {
  const source=(await db.query(ownerQuery(id,!absent))).rows[0].snapshot;
  const result=await db.transaction(async tx=>{
    await tx.exec(`set local fixture.owner='${id}'; set local role authenticated`);
    auth.mockResolvedValue({user:{id},supabase:client(tx,absent)});
    const get=path==="record/export"?full:learning;
    const response=await get(new Request("https://example.invalid/api/"+path,{headers:{"x-record-owner":id}}));
    expect(response.status).toBe(200);
    return response.json();
  });
  reconcile(path,result,source);
  return {source,result};
}

for(const id of ids) for(const path of ["record/export","record/learning"]) {
  test(path+" reconciles active occurrences for learner "+id.slice(-1),async()=>{
    const {source,result}=await compare(path,id);
    for(const [name,rows] of Object.entries(result)) if(Array.isArray(rows)){
      expect(rows.length).toBe(101);
      const changed=structuredClone(result);
      changed[name].pop();
      expect(()=>reconcile(path,changed,source)).toThrow();
      changed[name].push({...rows[100],sourceId:"peer"});
      expect(()=>reconcile(path,changed,source)).toThrow();
      const key=Object.keys(rows[100]).find(k=>k!=="sourceId");
      changed[name][100]={...rows[100],[key]:"altered"};
      expect(()=>reconcile(path,changed,source)).toThrow();
    }
    if(path==="record/export")expect(()=>reconcile(path,{...result,summary:"peer"},source)).toThrow();
  });
}
test("fresh installation without an activity store",async()=>{
  await db.exec("drop table student_activities");
  const {result}=await compare("record/export",ids[0],true);
  expect(result.activities).toEqual([]);
});
