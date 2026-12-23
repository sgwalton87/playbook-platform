// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

let db: PGlite;

// Start the disposable database separately from the timed behavior check.
beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
}, 30_000);

afterAll(async () => {
  await db?.close();
});

it("denies active media kits across a two-way block and keeps revocation after unblock", async () => {
  const owner = randomUUID();
  const peer = randomUUID();
  const viewAs = async (id: string | null) => {
    await db.exec("reset role");
    await db.query("select set_config('test.uid', $1, false)", [id ?? ""]);
    await db.exec(id ? "set role authenticated" : "set role anon");
  };
  const resolve = async (link: string) => (await db.query(
    "select scholar, athlete, media from public.resolve_portfolio_share($1)", [link],
  )).rows;


  await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      grant usage on schema private to anon, authenticated;
      create function auth.uid() returns uuid language sql as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table profiles (id uuid primary key, full_name text, username text, bio text,
        avatar_url text, cover_url text, nil_instagram text, instagram text, nil_tiktok text,
        tiktok text, nil_twitter text, twitter text, nil_brand_interests text[]);
      create table athlete_profiles (id uuid default gen_random_uuid(), scholar_id uuid,
        sport text, position text, secondary_position text, graduation_year int, highlight_url text);
      create table album_media (user_id uuid);
      create table portfolio_shares (share_id text primary key, scholar_id uuid,
        target_use text, packet jsonb, status text, expires_at timestamptz);
    `);
  await db.exec(readFileSync("supabase/migrations/202608160069_governed_portfolio_nil_media_kit.sql", "utf8"));
  const blocks = readFileSync("supabase/migrations/202608180100_messaging_block_user_authority.sql", "utf8");
  const start = blocks.indexOf("create or replace function private.user_block_exists(");
  expect(start).toBeGreaterThan(-1);
  await db.exec("create table user_blocks (blocker_id uuid, blocked_user_id uuid)");
  await db.exec(blocks.slice(start, blocks.indexOf("$$;", start) + 3));
  await db.exec("revoke all on function private.user_block_exists(uuid,uuid) from public");
  await db.exec(readFileSync("supabase/migrations/20261216212200_portfolio_block_withdrawal.sql", "utf8"));

  const link = "a".repeat(64);
  await db.query("insert into profiles (id, full_name) values ($1, 'Maple')", [owner]);
  await db.query(`insert into portfolio_shares (share_id, scholar_id, target_use, packet, status)
      values ($1, $2, 'nil', '{"include_bio":true}', 'active')`, [link, owner]);
  await viewAs(peer);
  expect(await resolve(link)).toHaveLength(1);
  for (const pair of [[owner, peer], [peer, owner]]) {
    await db.exec("reset role; delete from user_blocks");
    await db.query("insert into user_blocks values ($1, $2)", pair);
    await viewAs(peer);
    expect(await resolve(link)).toEqual([]);
    for (const viewer of [owner, null, randomUUID()]) {
      await viewAs(viewer);
      expect(await resolve(link)).toHaveLength(1);
    }
  }
  await viewAs(owner);
  await db.query("select public.revoke_portfolio_share($1)", [link]);
  await db.exec("reset role; delete from user_blocks");
  for (const viewer of [peer, null]) {
    await viewAs(viewer);
    expect(await resolve(link)).toEqual([]);
  }
}, 20_000);
