// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const reviewer = id(1), issuer = id(2), session = id(3);
const now = () => Math.floor(Date.now() / 1000);
const claims = (): Record<string, unknown> => ({
  sub: reviewer, role: "authenticated", is_anonymous: false,
  aal: "aal2", exp: now() + 3600, session_id: session,
  amr: [{ method: "password", timestamp: now() - 3600 }, { method: "totp", timestamp: now() - 15 }],
});
const setClaims = (claims: Record<string, unknown>) =>
  db.query("select set_config('fixture.verified_claims',$1,false)", [JSON.stringify(claims)]);
const reviewerLookup = (course = "fictional-course", organization = issuer, duty = "reviewer") =>
  db.query<{ reviewer: string | null }>("select credential_governance.lock_verified_reviewer($1,$2,$3) as reviewer",
    [organization, course, duty]);

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('fixture.verified_claims',true), '')::jsonb,'{}'::jsonb)
    $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    insert into auth.sessions (id,user_id,not_after) values
      ('${session}','${reviewer}',now()+interval '1 day'),
      ('${id(4)}','${id(5)}',null),
      ('${id(6)}','${reviewer}',now()-interval '1 minute');
  `);
  await db.exec(readFileSync("supabase/migrations/20261218103007_m40_private_credential_reviewer_roster.sql", "utf8"));
}, 25000);
afterAll(async () => { await db.close(); });

it("installs inactive, cannot manufacture authority from profile metadata, and exposes no roster or lookup to app roles", async () => {
  await setClaims({ ...claims(), app_metadata: { role: "admin" }, user_metadata: { role: "reviewer" } });
  expect((await reviewerLookup()).rows).toEqual([{ reviewer: null }]);
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec(`set role ${role}`);
    try {
      await expect(reviewerLookup()).rejects.toMatchObject({ code: "42501" });
      await expect(db.query("select * from credential_governance.staff_assignments")).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.exec("reset role");
    }
  }
});

it("requires named exact scope, active same-account session and fresh signed TOTP event", async () => {
  await db.exec(`
    insert into credential_governance.staff_assignments values
      ('${issuer}','fictional-course','${reviewer}','reviewer',now()-interval '1 day',now()+interval '1 day',null)
  `);
  await setClaims(claims());
  expect((await reviewerLookup()).rows).toEqual([{ reviewer }]);
  for (const [course, organization, duty] of [
    ["other-course", issuer, "reviewer"], ["fictional-course", id(9), "reviewer"],
    ["fictional-course", issuer, "appeal_reviewer"], ["fictional-course", issuer, "steward"],
  ] as const) expect((await reviewerLookup(course, organization, duty)).rows).toEqual([{ reviewer: null }]);

  for (const override of [
    { session_id: id(4) }, { session_id: id(6) }, { session_id: id(9) },
    { session_id: "invalid" }, { aal: "aal1" }, { is_anonymous: true },
    { role: "service_role" }, { exp: now() - 1 },
    { amr: [{ method: "token_refresh", timestamp: now() }] },
    { amr: [{ method: "totp", timestamp: now() - 301 }] },
    { amr: [{ method: "totp", timestamp: now() + 60 }] },
    { amr: [{ method: "totp", timestamp: "not-a-number" }] },
    { amr: null },
  ]) {
    await setClaims({ ...claims(), ...override });
    expect((await reviewerLookup()).rows).toEqual([{ reviewer: null }]);
  }

  await setClaims(claims());
  await db.query("update credential_governance.staff_assignments set revoked_at=now() where principal_id=$1", [reviewer]);
  expect((await reviewerLookup()).rows).toEqual([{ reviewer: null }]);
  await db.query("update credential_governance.staff_assignments set revoked_at=null where principal_id=$1", [reviewer]);
  await db.query("delete from auth.sessions where id=$1", [session]);
  expect((await reviewerLookup()).rows).toEqual([{ reviewer: null }]);
});
