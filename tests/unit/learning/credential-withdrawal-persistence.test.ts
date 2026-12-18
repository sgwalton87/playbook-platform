// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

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
}, 20000);
afterAll(async () => { await db.close(); });

it("denies raw history and the decision function to browser roles and unrelated DB principals", async () => {
  for (const role of ["authenticated", "anon", "unrelated_db_user"]) {
    await db.exec(`set role ${role}`);
    try {
      await expect(call(0, 30, 40)).rejects.toMatchObject({ code: "42501" });
      await expect(receipts()).rejects.toMatchObject({ code: "42501" });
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
