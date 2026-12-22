// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const scholar = "00000000-0000-0000-0000-000000000001";
const supporter = "00000000-0000-0000-0000-000000000002";
const outsider = "00000000-0000-0000-0000-000000000003";

// The disposable PostgreSQL/WASM startup is not an application latency budget.
const databaseFixtureTimeoutMs = 20_000;

it("writes only an opaque revision and confines reads to the affected supporter", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;
      create table public.support_relationships (
        id uuid primary key default gen_random_uuid(),
        scholar_id uuid not null references auth.users (id),
        supporter_id uuid references auth.users (id),
        status text not null
      );
      create publication supabase_realtime;
    `);
    await db.exec(readFileSync("supabase/migrations/20261217012000_support_context_invalidations.sql", "utf8"));
    await db.query("insert into auth.users values ($1), ($2), ($3)", [scholar, supporter, outsider]);
    await db.query("insert into support_relationships (scholar_id, supporter_id, status) values ($1, $2, 'active')", [scholar, supporter]);
    await db.query("update support_relationships set status = 'removed' where supporter_id = $1", [supporter]);
    expect((await db.query("select tablename from pg_publication_tables where pubname = 'supabase_realtime'")).rows)
      .toEqual([{ tablename: "support_context_invalidations" }]);
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [outsider]);
    expect((await db.query("select * from support_context_invalidations")).rows).toEqual([]);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [supporter]);
    const { rows } = await db.query<{ id: string; supporter_id: string; revision: number }>("select * from support_context_invalidations");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ id: expect.any(String), supporter_id: supporter, revision: 2 });
    await expect(db.query("update support_context_invalidations set revision = 0")).rejects.toMatchObject({ code: "42501" });
    await db.exec("reset role; set role anon");
    await expect(db.query("select * from support_context_invalidations")).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
}, databaseFixtureTimeoutMs);
