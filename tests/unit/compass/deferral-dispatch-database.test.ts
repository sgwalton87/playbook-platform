// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const target = "00000000-0000-4000-8000-000000000003";
const legacy = "00000000-0000-4000-8000-000000000004";

let db: PGlite;

// Start the disposable database separately from the timed behavior check.
beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
}, 30_000);

afterAll(async () => {
  await db?.close();
});

it("persists private deferrals and grants only one dispatch claim for the same reviewed request", async () => {
  await db.exec(`
      create role anon; create role authenticated; create schema auth; create schema private;
      grant usage on schema auth, private to authenticated;
      create table auth.users (id uuid primary key);
      insert into auth.users values ('${owner}'), ('${other}');
      create function auth.uid() returns uuid language sql
        as $$ select current_setting('fixture.actor')::uuid $$;
      create function private.current_user_is_onboarded_learner() returns boolean language sql
        as $$ select current_setting('fixture.learner') = 'true' $$;
      create table public.application_workspaces (id uuid primary key, scholar_id uuid);
      create table public.support_relationships (id uuid primary key, scholar_id uuid, status text,
        ended_at timestamptz, permissions jsonb);
      create table public.application_support_requests (id uuid primary key, scholar_id uuid,
        application_workspace_id uuid, support_relationship_id uuid, idempotency_key text,
        pbos_delivery_state text, state text);
      insert into public.application_workspaces values ('${target}', '${owner}');
      insert into public.support_relationships values ('${target}', '${owner}', 'active', null, '["support_tasks"]');
      insert into public.application_support_requests values
        ('${legacy}', '${owner}', '${target}', '${target}', 'legacy', 'PENDING', 'OPEN');
    `);
  await db.exec(readFileSync("supabase/migrations/20261218070000_compass_deferrals_and_support_dispatch.sql", "utf8"));
  await db.exec(`insert into public.application_support_requests values
      ('${target}', '${owner}', '${target}', '${target}', 'reviewed', 'PENDING', 'OPEN');
      set role authenticated; set fixture.actor='${owner}'; set fixture.learner='true';`);
  const defer = async (command: string, time: string | null = null, actor = owner) =>
    (await db.query<{ result: { dueAt: string | null } }>(
      "select public.compass_deferral($1,'academic-next-step',$2,$3) as result", [actor, command, time])).rows[0].result;
  const claim = async (id = target) =>
    (await db.query<{ claimed: boolean }>("select public.claim_application_support_dispatch($1) as claimed", [id])).rows[0].claimed;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  await expect(defer("schedule", "2001-01-01T00:00:00Z")).rejects.toThrow();
  await defer("schedule", tomorrow);
  await db.exec(`set fixture.actor='${other}'`);
  await expect(defer("read")).rejects.toThrow();
  expect((await defer("read", null, other)).dueAt).toBeNull();
  expect(await claim()).toBe(false);
  await db.exec(`set fixture.actor='${owner}'`);
  expect(Date.parse((await defer("read")).dueAt ?? "")).toBe(Date.parse(tomorrow));
  expect((await defer("clear")).dueAt).toBeNull();
  expect(await claim(legacy)).toBe(false);
  const claims = await Promise.all(Array.from({length: 10}, () => claim()));
  expect(claims.filter(Boolean)).toHaveLength(1);
  await expect(db.query("select * from private.application_support_dispatch_claims")).rejects.toThrow();
  await db.exec("set fixture.learner='false'");
  await expect(defer("read")).rejects.toThrow();
  await expect(claim()).rejects.toThrow();
}, 20000);
