// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/groups/consent/route";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({requireUser:session}));
const db = new PGlite();
const [scholar, guardian, verifier, outsider, group, caseId, replacement] =
  Array.from({length:7}, (_,i) => "10000000-0000-4000-8000-00000000000" + i);
const migration = readFileSync("supabase/migrations/20261217225900_m27_supervised_group_consent.sql", "utf8");
const invalidation = readFileSync("supabase/migrations/20261217225700_m27_inbox_invalidation.sql", "utf8");

// Execute the specific shipped definitions against minimal synthetic parent tables.
// Fail if a boundary disappears. This is not a full migration or hosted Realtime run.
function section(source:string, start:string, end:string) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a+1);
  if (a < 0 || b <= a) throw new Error("Missing SQL boundary for " + start);
  return source.slice(a,b);
}
beforeAll(async()=>{
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema private;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select current_setting('fixture.viewer')::uuid
    $$;
    create table auth.users(id uuid primary key);
    create table public.profiles(id uuid primary key);
    create table public.groups(id uuid primary key,name text not null);
    create table public.group_members(group_id uuid, profile_id uuid);
  `);
  await db.exec(section(invalidation,"create table public.group_inbox_invalidations","create function private.signal_group_inbox_block"));
  await db.exec(section(migration,"create table private.supervised_group_programs","create function private.is_supervised_group_participant"));
  await db.exec(section(migration,"create function private.supervised_group_deadline","create function private.may_discover_group"));
  await db.exec(section(migration,"create function private.invalidate_supervised_group","-- Invalidate the departing member"));
  await db.exec(section(migration,"create function public.review_supervised_group_participant","create or replace function private.pbos_user_has_active_conversation_access"));
  await db.exec(section(migration,"create function public.get_supervised_group_choices","-- Expiry does not itself write"));
  await db.exec(`
    insert into auth.users values ('${scholar}'),('${guardian}'),('${verifier}'),('${outsider}');
    insert into public.profiles select id from auth.users;
    insert into public.groups values ('${group}','Garden');
    insert into public.group_members values ('${group}','${scholar}');
    insert into private.supervised_group_programs values ('${group}','US-CA','M27-v1',now()+interval '5 days');
    insert into private.supervised_group_reviewers values ('${group}','${verifier}');
  `);
},30000);
afterAll(async()=>{await db.close();});

// Only the session and transport are simulated. Use the authenticated DB role,
// Postgres JSON timestamp serialization and real database error codes.
async function asViewer(id:string) {
  await db.query("select set_config('fixture.viewer',$1,true)",[id]);
  session.mockResolvedValue({user:{id},supabase:{rpc:async(name:string,args?:Record<string,unknown>)=>{
    await db.exec("savepoint request");
    try {
      if (name === "set_supervised_group_choice") {
        await db.query("select public.set_supervised_group_choice($1,$2,$3)",
          [args?.p_case_id,args?.p_purpose,args?.p_allowed]);
        return {data:null};
      }
      if (name !== "get_supervised_group_choices") throw new Error(name);
      const {rows} = await db.query<{choice:unknown}>("select row_to_json(c) choice from public.get_supervised_group_choices() c");
      return {data:rows.map(r=>r.choice)};
    } catch(error) {
      await db.exec("rollback to savepoint request");
      return {error};
    } finally {
      await db.exec("release savepoint request");
    }
  }}});
}
async function review(key:string,band="minor"){
  await asViewer(verifier);
  await db.query(`select public.review_supervised_group_participant($1,$2,$3,$4,now()+interval '3 days',
    case when $4='minor' then $5::uuid end,case when $4='minor' then now()+interval '1 day' end)`,
    [group,scholar,key,band,guardian]);
}
beforeEach(async()=>{
  await db.exec("begin; set local role authenticated");
  await review(caseId);
});
afterEach(async()=>{await db.exec("rollback");});
async function vote(viewerId:string,purpose:string,allowed:boolean,status=200) {
  await asViewer(viewerId);
  const response = await POST(new NextRequest("https://example.invalid/api/groups/consent",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({viewerId,caseId,purpose,allowed}),
  }));
  expect(response.status).toBe(status);
  if (status===200) expect(await response.json()).toEqual({ok:true,viewerId,caseId,purpose,allowed});
}
async function choices(id:string){
  await asViewer(id);
  const result = await GET();
  expect(result.status).toBe(200);
  return (await result.json()).choices;
}
async function signals(id:string) {
  await asViewer(id);
  const {rows} = await db.query("select viewer_id,revision::int from public.group_inbox_invalidations");
  return rows;
}
async function allowBoth(){
  for (const purpose of ["discovery","contact"]) {
    await vote(scholar,purpose,true);
    await vote(guardian,purpose,true);
  }
}

it("requires both discovery votes and both contact votes for a minor",async()=>{
  await vote(scholar,"discovery",true);
  await vote(scholar,"contact",true);
  expect(await choices(scholar)).toMatchObject([{discovery:true,contact:true,group_name:null,can_contact:false}]);
  expect(await choices(guardian)).toMatchObject([{actor_kind:"guardian",discovery:false,contact:false,group_name:null}]);
  await vote(guardian,"discovery",true);
  expect(await choices(scholar)).toMatchObject([{group_name:"Garden",can_contact:false}]);
  await vote(guardian,"contact",true);
  expect(await choices(scholar)).toMatchObject([{group_name:"Garden",can_contact:true}]);
  expect(await choices(guardian)).toMatchObject([{group_name:null,can_contact:false}]);
});
it("withdraws contact separately, signals each affected inbox and isolates the signals by viewer",async()=>{
  await allowBoth();
  await vote(guardian,"contact",false);
  expect(await choices(scholar)).toMatchObject([{contact:true,group_name:"Garden",can_contact:false}]);
  expect(await choices(guardian)).toMatchObject([{contact:false,discovery:true}]);
  for (const id of [guardian,scholar]) expect(await signals(id)).toEqual([{viewer_id:id,revision:6}]);
  expect(await signals(outsider)).toEqual([]);
  await vote(scholar,"discovery",false);
  expect(await choices(scholar)).toMatchObject([{discovery:false,group_name:null,can_contact:false}]);
});
it("rejects a nonparticipant without changing the vote or revision",async()=>{
  expect(await choices(outsider)).toEqual([]);
  await vote(outsider,"contact",true,403);
  expect(await signals(scholar)).toEqual([{viewer_id:scholar,revision:1}]);
  expect(await choices(scholar)).toMatchObject([{contact:false}]);
});
it("does not carry consent across review identifiers or accept a late vote for an old case",async()=>{
  await allowBoth();
  await review(replacement);
  await vote(guardian,"contact",true,403);
  expect(await choices(scholar)).toMatchObject([{case_id:replacement,discovery:false,contact:false,group_name:null,can_contact:false}]);
  await asViewer(verifier);
  await db.query("select public.revoke_supervised_group_review($1)",[replacement]);
  expect(await choices(scholar)).toEqual([]);
  expect(await choices(guardian)).toEqual([]);
});
it.each(["under_13","unknown"])("withholds controls and refuses writes for %s",async band=>{
  await review(replacement,band);
  expect(await choices(scholar)).toEqual([]);
  await asViewer(scholar);
  const result = await POST(new NextRequest("https://example.invalid/api/groups/consent",{
    method:"POST",body:JSON.stringify({viewerId:scholar,caseId:replacement,purpose:"discovery",allowed:true}),
  }));
  expect(result.status).toBe(403);
});
