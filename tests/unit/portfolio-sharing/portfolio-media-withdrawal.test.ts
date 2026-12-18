// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("withdraws portfolio media on the next read without widening or revoking a sibling link", async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const peer = randomUUID();
  const photos = "a".repeat(64);
  const film = "b".repeat(64);
  const avatarUrl = "https://example.invalid/avatar";
  const highlightUrl = "https://example.invalid/film";

  const viewAs = async (id: string | null) => {
    await db.exec("reset role");
    await db.query("select set_config('test.uid', $1, false)", [id ?? ""]);
    await db.exec(id ? "set role authenticated" : "set role anon");
  };
  const resolve = async (link: string) => (await db.query(
    "select scholar, athlete, media from public.resolve_portfolio_share($1)", [link],
  )).rows;

  try {
    // Seed two existing links. Only the film link may report the owner's media count.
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
    await db.query("insert into profiles (id, full_name, avatar_url, bio) values ($1, 'Maple', $2, 'Private')",
      [owner, avatarUrl]);
    await db.query("insert into athlete_profiles (scholar_id, highlight_url, sport) values ($1, $2, 'Tennis')",
      [owner, highlightUrl]);
    await db.query("insert into album_media values ($1), ($2)", [owner, peer]);
    await db.query(`
      insert into portfolio_shares (share_id, scholar_id, target_use, packet, status) values
        ($1, $3, 'nil', '{"include_profile_media":true}', 'active'),
        ($2, $3, 'nil', '{"include_highlight_film":true,"include_media_summary":true}', 'active')
    `, [photos, film, owner]);

    const scholar = { displayName: "Maple" };
    const photoView = [{ scholar: { ...scholar, avatarUrl }, athlete: {}, media: {} }];
    for (const viewer of [peer, null]) {
      await viewAs(viewer);
      expect(await resolve(photos)).toEqual(photoView);
      expect(await resolve(film)).toEqual([{ scholar, athlete: { highlightUrl }, media: { profileMediaCount: 1 } }]);
    }

    // Change only the source records. The same active links must reflect removal immediately.
    await db.exec("reset role");
    await db.query("update athlete_profiles set highlight_url = null where scholar_id = $1", [owner]);
    await db.query("delete from album_media where user_id = $1", [owner]);
    const cleared = [{ scholar, athlete: {}, media: { profileMediaCount: 0 } }];
    for (const viewer of [peer, null]) {
      await viewAs(viewer);
      expect(await resolve(film)).toEqual(cleared);
      expect(await resolve(photos)).toEqual(photoView);
    }

    await viewAs(owner);
    expect((await db.query("select public.revoke_portfolio_share($1) as revoked", [photos])).rows)
      .toEqual([{ revoked: true }]);
    for (const viewer of [peer, null]) {
      await viewAs(viewer);
      expect(await resolve(photos)).toEqual([]);
      expect(await resolve(film)).toEqual(cleared);
    }
  } finally {
    await db.close();
  }
}, 20_000);
