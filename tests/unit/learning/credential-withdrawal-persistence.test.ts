// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { fictionalNoticeWindow } from "../../fixtures/learning/credential-notice-contract";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const db = new PGlite();
const call = (
  version: number, request: number, proposal: number, action = "withdraw", reviewer = 21,
) => db.query(
  "select * from credential_rehearsal.append_decision($1,$2,$3,$4,$5,$6,$7)",
  [id(1), version, id(request), id(proposal), id(20), id(reviewer), action],
);
const receipts = async () => (await db.query(
  "select version, action from credential_rehearsal.decisions order by version",
)).rows;

beforeAll(async () => {
  await db.exec(`
    create role authenticated;
    create role anon;
    create role unrelated_db_user;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('fixture.actor', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql as $$
      select coalesce(nullif(current_setting('fixture.claims', true), '')::jsonb, '{}'::jsonb)
    $$;
    create table profiles (id uuid primary key);
    create table coin_ledger (scholar_id uuid, coins integer, xp integer);
    create table reward_events (scholar_id uuid);
    create table store_redemptions (scholar_id uuid);
    create table store_products (active boolean);
    insert into profiles values ('${id(10)}');
    insert into coin_ledger values ('${id(10)}',42,19);
  `);
  await db.exec(readFileSync("supabase/migrations/202608160033_canonical_learning_schema.sql", "utf8"));
  await db.exec(`
    insert into learning_courses (slug,title,description,pillar,certificate_name)
    values ('fixture','Practice','Synthetic','Finance','Practice');
    insert into learning_credentials (id,user_id,course_slug,credential_name,issued_at)
    values ('${id(1)}','${id(10)}','fixture','Practice','2026-12-17T00:00:00Z');
  `);
  await db.exec(readFileSync("tests/fixtures/learning/credential-withdrawal-persistence.sql", "utf8"));
  await db.exec(readFileSync("tests/fixtures/learning/credential-withdrawal-decision-gate.sql", "utf8"));
}, 20000);
afterAll(async () => { await db.close(); });

it("denies raw history and the decision function to browser roles and unrelated DB principals", async () => {
  for (const role of ["authenticated", "anon", "unrelated_db_user"]) {
    await db.exec(`set role ${role}`);
    try {
      await expect(call(0, 30, 40)).rejects.toMatchObject({ code: "42501" });
      await expect(receipts()).rejects.toMatchObject({ code: "42501" });
      await expect(db.query("select * from credential_rehearsal.decide_proposal($1,1,$2)", [id(90), id(91)]))
        .rejects.toMatchObject({ code: "42501" });
      await expect(db.query("select * from credential_rehearsal.owner_credential_status()")).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.exec("reset role");
    }
  }
  expect(await receipts()).toEqual([]);
});

it("appends a single withdrawal, rejects conflicting/stale decisions, and restores without changing earned history", async () => {
  const snapshot = async () => (await db.query(`
    select (select to_jsonb(c) from learning_credentials c where c.id = '${id(1)}') as issuance,
           (select jsonb_agg(to_jsonb(l)) from coin_ledger l) as ledger
  `)).rows;
  const before = await snapshot();
  const projection = async (actor: string, onlyActive = false) => {
    await db.query("select set_config('fixture.actor', $1, false)", [actor]);
    const filter = onlyActive ? " where current_status = 'active'" : "";
    return (await db.query(
      "select credential_id, current_status, status_version from credential_rehearsal.owner_credential_status()" + filter,
    )).rows;
  };
  expect(await projection(id(10))).toEqual([{ credential_id: id(1), current_status: "active", status_version: 0 }]);
  expect(await projection(id(11))).toEqual([]);
  expect(await projection("")).toEqual([]);
  await expect(call(0, 29, 39, "restore")).rejects.toMatchObject({ code: "22023" });
  await expect(call(0, 30, 40, "withdraw", 20)).rejects.toMatchObject({ code: "22023" });
  expect((await call(0, 30, 40)).rows).toEqual([{ version: 1, current: false, replayed: false }]);
  expect((await call(0, 30, 40)).rows).toEqual([{ version: 1, current: false, replayed: true }]);
  expect(await projection(id(10))).toEqual([{ credential_id: id(1), current_status: "withdrawn", status_version: 1 }]);
  expect(await projection(id(10), true)).toEqual([]);
  expect(await projection(id(11))).toEqual([]);
  await expect(call(0, 30, 41)).rejects.toMatchObject({ code: "22023" });
  await expect(call(0, 31, 41)).rejects.toMatchObject({ code: "40001" });
  await expect(call(1, 31, 41)).rejects.toMatchObject({ code: "22023" });
  await expect(call(1, 31, 40, "restore", 22)).rejects.toMatchObject({ code: "23505" });
  expect((await call(1, 31, 41, "restore", 22)).rows).toEqual([{ version: 2, current: true, replayed: false }]);
  expect((await call(0, 30, 40)).rows).toEqual([{ version: 1, current: true, replayed: true }]);
  expect(await projection(id(10), true)).toEqual([{ credential_id: id(1), current_status: "active", status_version: 2 }]);
  expect(await receipts()).toEqual([{version: 1, action: "withdraw"}, {version: 2, action: "restore"}]);
  for (const statement of ["delete from", "truncate table", "update"]) {
    const suffix = statement === "update" ? " set action='restore'" : "";
    await expect(db.exec(`${statement} credential_rehearsal.decisions${suffix}`)).rejects.toMatchObject({ code: "55000" });
  }
  expect(await snapshot()).toEqual(before);
});

it("checks session freshness, scope, notice and independent appeal at the same boundary that writes the decision", async () => {
  await db.exec(`
    insert into profiles values ('${id(11)}');
    insert into learning_credentials (id,user_id,course_slug,credential_name)
    values ('${id(2)}','${id(11)}','fixture','Second learner');
    insert into credential_rehearsal.issuer_scope values ('${id(2)}','${id(50)}');
    insert into credential_rehearsal.assignments
    select issuer, course, principal, duty, now()-interval '1 day', now()+interval '1 day', null
    from (values
      ('${id(50)}'::uuid,'fixture','${id(20)}'::uuid,'steward'),
      ('${id(50)}'::uuid,'fixture','${id(20)}'::uuid,'reviewer'),
      ('${id(50)}'::uuid,'fixture','${id(21)}'::uuid,'reviewer'),
      ('${id(50)}'::uuid,'fixture','${id(21)}'::uuid,'appeal_reviewer'),
      ('${id(50)}'::uuid,'fixture','${id(22)}'::uuid,'appeal_reviewer'),
      ('${id(51)}'::uuid,'fixture','${id(23)}'::uuid,'reviewer')
    ) roles(issuer,course,principal,duty);
    insert into credential_rehearsal.reauth_receipts values
      ('steward','${id(20)}',now(),null), ('reviewer','${id(21)}',now(),null),
      ('appeal','${id(22)}',now(),null), ('other','${id(23)}',now(),null),
      ('earlier','${id(21)}',now()-interval '20 minutes',null);
    insert into credential_rehearsal.proposals
      (id,credential_id,proposed_by,evidence_ref,revision,expected_version,response_due_at,action,reason)
    values
      ('${id(60)}','${id(2)}','${id(20)}','synthetic-only',2,0,now()+interval '1 day','withdraw','wrong_recipient'),
      ('${id(61)}','${id(2)}','${id(20)}','synthetic-only',1,1,now()-interval '1 day','restore','appeal_upheld');
  `);
  const session = async (actor: number | null, key: string, aal = "aal2") => {
    await db.query("select set_config('fixture.actor',$1,false), set_config('fixture.claims',$2,false)",
      [actor === null ? "" : id(actor), JSON.stringify({ session_id: key, aal })]);
  };
  const decide = (proposal = 60, revision = 2, request = 70) => db.query(
    "select * from credential_rehearsal.decide_proposal($1,$2,$3)", [id(proposal), revision, id(request)],
  );
  const noDecision = async (promise: ReturnType<typeof decide>) =>
    expect(promise).rejects.toMatchObject({ code: "42501" });

  await session(null, "reviewer");
  await noDecision(decide());
  await session(21, "reviewer", "aal1");
  await noDecision(decide());
  await session(21, "reviewer");
  await noDecision(decide()); // Notice response window still open.
  // Use the actual fictional notice contract, and only update the test proposal when it yields human review.
  const now = Date.now();
  const scope = { proposal: id(60), revision: 2, recipient: id(11) };
  const receipt = { ...scope, receipt: "fictional-notice", state: "accessible" as const, at: now - 120_000 };
  const options = { observedAt: now, minResponseMs: 60_000 };
  const projectNotice = async (receipts: Parameters<typeof fictionalNoticeWindow>[1]) => {
    const result = fictionalNoticeWindow(scope, receipts, options);
    if (result.status === "human-review" && result.dueAt !== null) {
      await db.query("update credential_rehearsal.proposals set response_due_at = to_timestamp($2::double precision/1000) where id=$1 and revision=2",
        [id(60), result.dueAt]);
    }
    return result.status;
  };
  expect(await projectNotice([{ ...receipt, revision: 1 }])).toBe("hold");
  await noDecision(decide());
  expect(await projectNotice([receipt, { ...receipt, receipt: "reported-block", state: "blocked" }])).toBe("hold");
  await noDecision(decide());
  expect(await projectNotice([{ ...receipt, at: now - 10_000 }])).toBe("awaiting-response");
  await noDecision(decide());
  expect(await projectNotice([receipt, receipt])).toBe("human-review");
  // Notice alone has not written a decision. The existing independent-review, actor and appeal checks still apply.
  await noDecision(decide(60, 1)); // Stale case review.
  await session(21, "earlier");
  await noDecision(decide());
  await session(21, "other");
  await noDecision(decide());
  await session(23, "other");
  await noDecision(decide());
  await session(20, "steward");
  await noDecision(decide());
  await session(21, "reviewer");
  await db.exec("update credential_rehearsal.assignments set revoked_at = now() where duty = 'steward'");
  await noDecision(decide());
  await db.exec("update credential_rehearsal.assignments set revoked_at = null where duty = 'steward'");
  const before = await db.query("select count(*)::integer as count from credential_rehearsal.decisions where credential_id = $1", [id(2)]);
  expect(before.rows).toEqual([{ count: 0 }]);
  expect((await decide()).rows).toEqual([{ version: 1, current: false, replayed: false }]);
  expect((await decide()).rows).toEqual([{ version: 1, current: false, replayed: true }]);
  await noDecision(decide(61, 1, 71)); // Original reviewer cannot decide appeal even with a grant.
  await session(22, "appeal");
  expect((await decide(61, 1, 71)).rows).toEqual([{ version: 2, current: true, replayed: false }]);
  expect((await db.query(
    "select reviewer_id,action from credential_rehearsal.decisions where credential_id = $1 order by version", [id(2)],
  )).rows).toEqual([{ reviewer_id: id(21), action: "withdraw" }, { reviewer_id: id(22), action: "restore" }]);
});
