import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const owner = "00000000-0000-0000-0000-000000000001";
const peer = "00000000-0000-0000-0000-000000000002";
const priorSession = "00000000-0000-0000-0000-000000000011";
const currentSession = "00000000-0000-0000-0000-000000000012";
const expiredSession = "00000000-0000-0000-0000-000000000013";

let db: PGlite;

// Keep cold WASM startup separate from the default five-second policy check.
beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
}, 30_000);

afterAll(async () => {
  await db?.close();
});

it("requires a current owner session for private Feed reads and preserves public reads", async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema private;
    grant usage on schema auth, private to authenticated;
    create function auth.jwt() returns jsonb language sql stable
      as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable
      as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz);
    create table public.feed_posts (id integer primary key, user_id uuid not null, visibility text not null);
    alter table public.feed_posts enable row level security;
    grant select on public.feed_posts to anon, authenticated;
    create policy feed_public on public.feed_posts for select using (visibility = 'public');
    create policy feed_owner on public.feed_posts for select to authenticated using (user_id = auth.uid());
  `);
  await db.exec(readFileSync("supabase/migrations/20261217015500_private_feed_session_revocation.sql", "utf8"));
  await db.query("insert into public.feed_posts values (1, $1, 'public'), (2, $1, 'private'), (3, $2, 'private')", [owner, peer]);
  await db.query("insert into auth.sessions values ($1, $3, null), ($2, $3, null), ($4, $3, now() - interval '1 minute')",
    [priorSession, currentSession, owner, expiredSession]);
  const read = async () => (await db.query<{ id: number }>("select id from public.feed_posts order by id")).rows.map(row => row.id);
  const setClaims = (sub: string, session_id?: string) => db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub, session_id })]);

  await db.exec("set role authenticated");
  await setClaims(owner, priorSession);
  expect(await read()).toEqual([1, 2]);
  await db.exec("reset role");
  await db.query("delete from auth.sessions where id = $1", [priorSession]);
  await db.exec("set role authenticated");
  expect(await read()).toEqual([1]);
  for (const unusable of [undefined, "malformed", expiredSession]) {
    await setClaims(owner, unusable);
    expect(await read()).toEqual([1]);
  }
  await setClaims(peer, currentSession);
  expect(await read()).toEqual([1]);
  await setClaims(owner, currentSession);
  expect(await read()).toEqual([1, 2]);

  await db.exec("reset role; set role anon");
  expect(await read()).toEqual([1]);
});
