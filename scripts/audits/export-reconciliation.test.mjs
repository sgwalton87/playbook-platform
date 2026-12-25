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
    create table student_activities(id text,student_id text,activity_name text,total_hours numeric,volunteer_hours numeric);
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
      insert into student_activities select '${id}'||i,'${id}',' Activity ',case when i=1 then null when i=2 then 0 else i/2.0 end,7.25 from generate_series(1,101) i;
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
function client(tx, absent, legacy) {
  return {
    rpc:async name=>({data:absent && name==="record_activity_store_absent"}),
    from(table) {
      let fields, order=" ", limit, exact;
      const clauses=[], values=[];
      const filter=(key, op, val)=>{
        values.push(val);
        clauses.push(key+op+"$"+values.length);
        return q;
      };
      const q={
        select(x,options){fields=x;exact=options?.count==="exact";return q;},
        eq:(k,v)=>filter(k,"=",v),gt:(k,v)=>filter(k,">",v),
        is(k,v){expect(v).toBeNull();clauses.push(k+" is null");return q;},
        order(k){order=" order by "+k;return q;},limit(n){limit=n;return q;},
        then(resolve,reject){
          if(absent && table==="student_activities")return resolve({error:{code:"PGRST205"}});
          // A REST schema error does not abort the next request's transaction.
          if(legacy && table==="student_activities" && fields.includes("volunteer_hours")){
            return resolve({error:{code:"42703",message:"column volunteer_hours does not exist"}});
          }
          // Cap the transport below the request size. Compute the count before the cap.
          tx.query(`select ${fields}, count(*) over()::int as fixture_count from ${table}
            where ${clauses.join(" and ")}${order} limit ${Math.min(limit,37)}`,values)
            .then(({rows})=>{
              const count=exact ? rows[0]?.fixture_count ?? 0 : null;
              const data=rows.map(row=>{const copy={...row};delete copy.fixture_count;return copy;});
              resolve({data,count});
            },reject);
        }
      };
      return q;
    }
  };
}

async function compare(path,id,absent=false) {
  const source=(await db.query(ownerQuery(id,!absent))).rows[0].snapshot;
  const legacy=!absent && !(await db.query(
    "select 1 from information_schema.columns where table_schema='public' and table_name='student_activities' and column_name='volunteer_hours'"
  )).rows.length;
  const result=await db.transaction(async tx=>{
    await tx.exec(`set local fixture.owner='${id}'; set local role authenticated`);
    auth.mockResolvedValue({user:{id},supabase:client(tx,absent,legacy)});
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
    if(path==="record/export"){
      expect(result.activities.find(row=>row.sourceId===id+"1").hours).toBe(7.25);
      expect(result.activities.find(row=>row.sourceId===id+"2").hours).toBe(0);
    }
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
test("legacy activity store still exports both learners independently",async()=>{
  await db.exec("alter table student_activities drop column volunteer_hours");
  try {
    for(const id of ids){
      const {result}=await compare("record/export",id);
      expect(result.activities).toHaveLength(101);
      expect(result.activities.find(row=>row.sourceId===id+"1").hours).toBeNull();
    }
  } finally {
    await db.exec("alter table student_activities add column volunteer_hours numeric default 7.25");
  }
});
test("fresh installation without an activity store",async()=>{
  await db.exec("drop table student_activities");
  const {result}=await compare("record/export",ids[0],true);
  expect(result.activities).toEqual([]);
});
