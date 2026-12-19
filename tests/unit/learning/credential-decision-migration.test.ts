// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const apply = (path: string) => db.exec(readFileSync("supabase/migrations/" + path, "utf8"));
const record = (p = 60, rev = 1, request = 80) => db.query(
  "select * from credential_governance.record_review($1,$2,$3)", [id(p), rev, id(request)],
);
const session = (person: number, mfaAge = 15) => {
  const now = Math.floor(Date.now() / 1000);
  return db.query("select set_config('fixture.claims',$1,false)", [JSON.stringify({
    sub:id(person), role:"authenticated", is_anonymous:false, aal:"aal2", exp:now+3600, session_id:id(person+100),
    amr:[{method:"totp",timestamp:now-mfaAge}],
  })]);
};

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('fixture.claims',true), '')::jsonb,'{}'::jsonb)
    $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create table profiles (id uuid primary key);
    create table coin_ledger (scholar_id uuid, coins integer, xp integer);
    create table reward_events (scholar_id uuid);
    create table store_products (active boolean);
    create table store_redemptions (scholar_id uuid);
    insert into profiles values ('${id(10)}');
    insert into coin_ledger values ('${id(10)}',42,19);
    insert into auth.sessions
      select session_id,person_id,null from (values
        ('${id(120)}'::uuid,'${id(20)}'::uuid), ('${id(121)}'::uuid,'${id(21)}'::uuid),
        ('${id(122)}'::uuid,'${id(22)}'::uuid)
      ) as fictional(session_id,person_id);
  `);
  await apply("202608160033_canonical_learning_schema.sql");
  await apply("20261218103007_m40_private_credential_reviewer_roster.sql");
  await apply("20261218103331_m40_private_credential_decision_transaction.sql");
  await apply("20261218103901_m40_owner_credential_standing_projection.sql");
  await db.exec(`
    insert into learning_courses (slug,title,description,pillar,certificate_name)
      values ('fixture','Practice','Synthetic','Finance','Practice');
    insert into learning_credentials (id,user_id,course_slug,credential_name)
      values ('${id(1)}','${id(10)}','fixture','Fictional completion');
    insert into credential_governance.credential_issuer_bindings values ('${id(1)}','${id(50)}');
    insert into credential_governance.staff_assignments
    select '${id(50)}'::uuid,'fixture',principal,duty,now()-interval '1 day',now()+interval '1 day',null
    from (values ('${id(20)}'::uuid,'steward'), ('${id(20)}'::uuid,'reviewer'),
      ('${id(21)}'::uuid,'reviewer'), ('${id(21)}'::uuid,'appeal_reviewer'), ('${id(22)}'::uuid,'appeal_reviewer')
    ) as roster(principal,duty);
    insert into credential_governance.decision_proposals
      (id,credential_id,proposed_by,revision,expected_version,evidence_ref,policy_version,notice_delivered_at,response_due_at,action,reason)
    values
      ('${id(60)}','${id(1)}','${id(20)}',1,0,'${id(70)}','fictional-1',now()-interval '2 days',now()-interval '1 day','withdraw','wrong_recipient'),
      ('${id(61)}','${id(1)}','${id(20)}',1,1,'${id(71)}','fictional-1',now()-interval '2 days',now()-interval '1 day','restore','appeal_upheld');
  `);
}, 35000);
afterAll(async () => { await db.close(); });
async function ownerStanding() {
  await session(10);
  await db.exec("set role authenticated");
  try {
    return (await db.query("select id,standing,standing_version,completed_modules from public.read_my_course_credential_standing($1)",
      [id(10)])).rows;
  } finally {
    await db.exec("reset role");
  }
}

it("gives authenticated learners only their own approved status fields, never reviewer data", async () => {
  expect(await ownerStanding()).toEqual([{id:id(1),standing:"active",standing_version:0,completed_modules:null}]);
  await session(11);
  await db.exec("set role authenticated");
  try {
    await expect(db.query("select * from public.read_my_course_credential_standing($1)",[id(10)]))
      .rejects.toMatchObject({code:"42501"});
    expect((await db.query("select * from public.read_my_course_credential_standing($1)",[id(11)])).rows).toEqual([]);
  } finally {
    await db.exec("reset role");
  }
  await session(10);
  await db.exec("set role anon");
  try {
    await expect(db.query("select * from public.read_my_course_credential_standing($1)",[id(10)]))
      .rejects.toMatchObject({code:"42501"});
  } finally {
    await db.exec("reset role");
  }
});


it("installs disabled even for the fixture owner, and exposes neither the write nor private records to app roles", async () => {
  await session(21);
  await expect(record()).rejects.toMatchObject({ code: "42501" });
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec(`set role ${role}`);
    try {
      await expect(record()).rejects.toMatchObject({ code: "42501" });
      await expect(db.query("select * from credential_governance.credential_decisions")).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.exec("reset role");
    }
  }
});

it("uses the private roster transactionally, preserves issuance and rewards, and can freeze decisions without undoing history", async () => {
  const snapshot = async () => (await db.query(`
    select (select to_jsonb(c) from learning_credentials c) as issuance,
      (select to_jsonb(l) from coin_ledger l) as reward
  `)).rows;
  const before = await snapshot();
  await db.exec("update credential_governance.decision_switch set enabled=true");
  await session(21, 600);
  await expect(record()).rejects.toMatchObject({ code: "42501" });
  await session(20);
  await expect(record()).rejects.toMatchObject({ code: "42501" });
  await session(21);
  await db.exec("update credential_governance.decision_proposals set response_due_at=now()+interval '1 hour'");
  await expect(record()).rejects.toMatchObject({ code: "42501" });
  await db.exec("update credential_governance.decision_proposals set response_due_at=now()-interval '1 hour'");
  await expect(record(60, 2)).rejects.toMatchObject({ code: "42501" });
  expect((await db.query("select count(*)::int as n from credential_governance.credential_decisions")).rows).toEqual([{n:0}]);
  expect((await record()).rows).toEqual([{ decision_version:1, current_status:"withdrawn", replayed:false }]);
  expect((await record()).rows).toEqual([{ decision_version:1, current_status:"withdrawn", replayed:true }]);
  expect(await ownerStanding()).toEqual([{id:id(1),standing:"withdrawn",standing_version:1,completed_modules:null}]);
  await session(21);
  await expect(record(61, 1, 81)).rejects.toMatchObject({ code: "42501" });
  await session(22);
  await expect(record(61, 1, 80)).rejects.toMatchObject({ code: "22023" });
  expect((await record(61, 1, 81)).rows).toEqual([{ decision_version:2, current_status:"active", replayed:false }]);
  expect(await ownerStanding()).toEqual([{id:id(1),standing:"active",standing_version:2,completed_modules:null}]);
  await session(21);
  expect((await record()).rows).toEqual([{ decision_version:1, current_status:"active", replayed:true }]);
  await expect(db.exec("delete from credential_governance.credential_decisions")).rejects.toMatchObject({code:"55000"});
  expect(await snapshot()).toEqual(before);
  await db.exec("update credential_governance.decision_switch set enabled=false");
  await expect(record()).rejects.toMatchObject({code:"42501"});
  expect((await db.query("select version,action from credential_governance.credential_decisions order by version")).rows)
    .toEqual([{version:1,action:"withdraw"},{version:2,action:"restore"}]);
});
