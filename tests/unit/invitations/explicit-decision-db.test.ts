// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";

const owner="10000000-0000-4000-8000-000000000001";
const peer="10000000-0000-4000-8000-000000000002";
function original(path:string, schema:string) {
  const text=readFileSync(path,"utf8");
  const start=text.indexOf("create or replace function "+schema+".claim_support_invitation(");
  if(start<0) throw new Error("Missing claim function");
  return text.slice(start,text.indexOf("$$;",start)+3);
}

it("requires explicit decisions through both claim functions and preserves invitation outcomes",async()=>{
  const db=new PGlite();
  try {
    await db.exec(`
      create schema private;
      create schema auth;
      create role authenticated;
      create role anon;
      create function auth.uid() returns uuid language sql as $$ select '${owner}'::uuid $$;
      create function auth.jwt() returns jsonb language sql as $$ select '{"email":"fixture@example.invalid"}'::jsonb $$;
      create table public.support_invitations(id uuid default gen_random_uuid(), token text, status text default 'pending',
        scholar_id uuid default '${peer}',invitee_user_id uuid,invitee_email text default 'fixture@example.invalid',
        invitee_name text default 'Fixture',relationship text,permissions jsonb default '[]',destination text,
        accepted_at timestamptz,declined_at timestamptz);
      create table public.support_relationships(scholar_id uuid,supporter_id uuid,supporter_email text,supporter_name text,
        relationship text,permissions jsonb,source_invitation_id uuid,status text);
      create table public.mentor_validation_requests(id uuid default gen_random_uuid(),invitation_id uuid,scholar_id uuid,
        mentor_user_id uuid,mentor_email text,mentor_name text,status text);
      create function public.verified_zero_data_relationship_ready(text,uuid) returns boolean language sql
        as $$ select $1='college_recruiter' and $2='${owner}'::uuid $$;
      insert into public.support_invitations(token,relationship,destination) values
        ('family','parent_guardian','/family-os'),('mentor','mentor','/mentor-os'),('decline','mentor','/mentor-os');
      insert into public.support_invitations(token,relationship,destination,invitee_user_id,invitee_email) values
        ('own','college_recruiter','/recruiting-os','${owner}','private-routing@playbook.invalid'),
        ('other','college_recruiter','/recruiting-os','${peer}','fixture@example.invalid');
      ${original("supabase/migrations/202608160067_verified_recruiting_directory_connections.sql","private")}
      ${original("supabase/migrations/202608160017_support_invitation_rls_hardening.sql","public")}
      grant usage on schema private to authenticated;
      revoke all on function private.claim_support_invitation(text,text),public.claim_support_invitation(text,text) from public;
      grant execute on function private.claim_support_invitation(text,text),public.claim_support_invitation(text,text) to authenticated;
    `);
    await db.exec(readFileSync("supabase/migrations/20261226033000_explicit_invitation_decision.sql","utf8"));
    await db.exec("set role authenticated");
    for(const scope of ["public","private"]) {
      for(const args of ["'family'","'family',null","'family','invalid'"]){
        await expect(db.query("select * from "+scope+".claim_support_invitation("+args+")"))
          .rejects.toMatchObject({code:"22023"});
      }
    }
    const decide=(token:string,status="accepted")=>db.query(
      "select * from public.claim_support_invitation($1,$2)",[token,status]);
    await expect(decide("other")).rejects.toMatchObject({code:"42501"});
    expect((await decide("own")).rows).toMatchObject([{activation_state:"active_relationship_only"}]);
    expect((await decide("family")).rows).toMatchObject([{activation_state:"active"}]);
    await expect(decide("family")).rejects.toMatchObject({code:"23505"});
    expect((await decide("mentor")).rows).toMatchObject([{activation_state:"pending_validation",validation_request_id:expect.any(String)}]);
    expect((await decide("decline","declined")).rows).toMatchObject([{status:"declined",activation_state:"declined"}]);
    await db.exec("reset role");
    expect((await db.query("select token from support_invitations where status='pending'")).rows).toEqual([{token:"other"}]);
    expect((await db.query("select relationship from support_relationships order by relationship")).rows)
      .toEqual([{relationship:"college_recruiter"},{relationship:"parent_guardian"}]);
    expect((await db.query("select status from mentor_validation_requests")).rows).toEqual([{status:"pending"}]);
    expect((await db.query("select has_function_privilege('anon','public.claim_support_invitation(text,text)','execute') as allowed")).rows)
      .toEqual([{allowed:false}]);
  } finally { await db.close(); }
},30000);
