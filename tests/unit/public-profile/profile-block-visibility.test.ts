// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

async function installProjections(db: PGlite) {
  // Only the host schemas, caller identity and profile columns are synthetic.
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create schema private;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema private to authenticated;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.actor', true), '')::uuid $$;
    create table public.profiles (
      id uuid primary key, username text, full_name text, first_name text, last_name text,
      role text, profile_mode text, requested_role text, created_at timestamptz,
      avatar_url text, cover_url text, bio text, location text, city text, state text,
      school text, sport text, grad_year integer, grade text, gpa numeric,
      weighted_gpa text, unweighted_gpa text, academic_gpa text, sat_score text, act_score text,
      intended_major text, dream_school text, "position" text, height text, weight text,
      dominant_hand text, jersey_number text, travel_team text, club_team text, coach_name text,
      highlight_reel_url text, hudl text, youtube text, tiktok text, instagram text, twitter text,
      linkedin text, ideal_profession text, desired_salary_range text, recruiting_status text,
      desired_college_level text, favorite_quote text, xp integer, coin_balance integer,
      profile_visibility text
    );
  `);
  for (const migration of [
    "202608160020_profile_role_alias_hardening",
    "202608160032_network_feed_projection_convergence",
    "202608160051_public_projection_definer_surface_hardening",
    "202608160078_public_profile_privacy_fail_closed",
    "202608160079_network_connection_lifecycle_authority",
    "202608170081_network_public_profile_link_authority",
    "202608170086_feed_author_identity_privacy_convergence",
    "20261216170800_profile_audience_withdrawal",
  ]) {
    await db.exec(readFileSync(`supabase/migrations/${migration}.sql`, "utf8"));
  }
}

it("removes blocked profiles from all four identity readers on the next lookup", async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const peer = randomUUID();
  const viewAs = async (actor: string | null) => {
    await db.exec(actor ? "set role authenticated" : "set role anon");
    await db.query("select set_config('test.actor', $1, false)", [actor ?? ""]);
  };
  const profile = async () => (await db.query(
    "select id from public.get_public_scholar_profile('maple')",
  )).rows;
  const checkPeer = async (visible: boolean) => {
    await viewAs(peer);
    const expected = visible ? [{ id: owner }] : [];
    expect(await profile()).toEqual(expected);
    expect((await db.query("select id from public.get_public_network_directory('maple')")).rows).toEqual(expected);
    for (const reader of ["get_public_member_identities", "get_network_public_profile_linkable_ids"]) {
      expect((await db.query(
        `select id from public.${reader}(array[$1::uuid])`, [owner],
      )).rows).toEqual(expected);
    }
  };
  try {
    await installProjections(db);
    // Install the actual symmetric predicate without the unrelated conversation migrations.
    const authority = readFileSync(
      "supabase/migrations/202608180100_messaging_block_user_authority.sql", "utf8",
    );
    const helper = authority.match(/create or replace function private\.user_block_exists\([\s\S]*?\$\$;/);
    if (!helper) throw new Error("Missing block predicate");
    await db.exec(`
      create table public.user_blocks (blocker_id uuid, blocked_user_id uuid);
      alter table public.user_blocks enable row level security;
      ${helper[0]}
      revoke all on function private.user_block_exists(uuid,uuid) from public, anon, authenticated;
    `);
    await db.query("insert into auth.users values ($1), ($2)", [owner, peer]);
    await db.query(`insert into profiles (id, username, role)
      values ($1, 'maple', 'scholar'), ($2, 'pine', 'scholar')`, [owner, peer]);
    await viewAs(owner);
    await db.exec("select * from public.set_public_profile_visibility(true, 'public-profile-v1')");
    await checkPeer(true);
    await db.exec("reset role");
    await db.exec(readFileSync("supabase/migrations/20261216202000_profile_block_visibility.sql", "utf8"));
    await checkPeer(true);
    for (const pair of [[owner, peer], [peer, owner]]) {
      await db.exec("reset role");
      await db.query("insert into public.user_blocks values ($1, $2)", pair);
      await checkPeer(false);
      await viewAs(owner);
      expect(await profile()).toEqual([{ id: owner }]);
      await viewAs(null);
      expect(await profile()).toEqual([{ id: owner }]);
      await db.exec("reset role; delete from public.user_blocks");
      await checkPeer(true);
    }
    await viewAs(owner);
    await db.exec("select * from public.set_public_profile_visibility(false, null)");
    await checkPeer(false);
    await viewAs(null);
    expect(await profile()).toEqual([]);
  } finally {
    await db.close();
  }
}, 30_000);
