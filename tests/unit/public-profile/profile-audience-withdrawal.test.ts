// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { confirmedChange, CONSENT_VERSION, privacyStatus, visibility } from "@/lib/portfolio/publicProfilePrivacy";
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

it("withdraws the same Scholar from Feed links, Network discovery and saved profile lookups", async () => {
  const db = new PGlite();
  const scholar = randomUUID();
  const peer = randomUUID();
  const viewAs = async (id: string | null) => {
    await db.exec(id ? "set role authenticated" : "set role anon");
    await db.query("select set_config('test.actor', $1, false)", [id ?? ""]);
  };
  const publish = (visible: boolean) =>
    db.query<{ revoked_at: Date | null; active_consent: boolean; profile_visibility: string }>(
      "select * from public.set_public_profile_visibility($1, $2)", [visible, visible ? "public-profile-v1" : null],
    );
  const feed = async () => (await db.query<{ username: string }>(
    "select username from public.get_public_member_identities(array[$1::uuid])", [scholar],
  )).rows;
  const profile = async (username: string) => (await db.query(
    "select * from public.get_public_scholar_profile($1)", [username],
  )).rows;
  const links = async () => (await db.query(
    "select id from public.get_network_public_profile_linkable_ids(array[$1::uuid])", [scholar],
  )).rows;
  const directory = async () => (await db.query(
    "select id from public.get_public_network_directory('maple')",
  )).rows;
  const relationship = async () => (await db.query(
    "select id from public.get_network_member_identities(array[$1::uuid])", [scholar],
  )).rows;

  try {
    await installProjections(db);
    await db.query("insert into auth.users values ($1), ($2)", [scholar, peer]);
    await db.query(`
      insert into profiles (id, username, role, academic_gpa, sat_score)
      values ($1, 'maple', 'scholar', '3.8', '1240'), ($2, 'pine', 'scholar', null, null)
    `, [scholar, peer]);
    await db.query("insert into user_connections (user_id, connected_user_id) values ($1,$2), ($2,$1)",
      [scholar, peer]);

    await viewAs(peer);
    expect(await relationship()).toEqual([{ id: scholar }]);
    expect(await profile("maple")).toEqual([]);
    expect(await links()).toEqual([]);

    await viewAs(scholar);
    await publish(true);
    await viewAs(peer);
    expect(await links()).toEqual([{ id: scholar }]);
    expect(await directory()).toEqual([{ id: scholar }]);
    const saved = await feed();
    expect(saved).toEqual([{ username: "maple" }]);
    const oldUsername = saved[0].username;
    for (const actor of [peer, null]) {
      await viewAs(actor);
      expect(await feed()).toEqual(saved);
      expect(await profile(oldUsername)).toMatchObject([
        { id: scholar, academic_gpa: null, sat_score: null },
      ]);
    }

    await viewAs(scholar);
    const [withdrawn] = (await publish(false)).rows;
    expect(withdrawn).toMatchObject({ profile_visibility: "private", active_consent: false });
    expect(withdrawn.revoked_at).toBeTruthy();
    expect((await publish(false)).rows[0].revoked_at).toEqual(withdrawn.revoked_at);
    for (const actor of [peer, null]) {
      await viewAs(actor);
      expect(await profile(oldUsername)).toEqual([]);
      expect(await feed()).toEqual([]);
    }
    await expect(publish(true)).rejects.toMatchObject({ code: "42501" });
    await expect(links()).rejects.toMatchObject({ code: "42501" });
    await viewAs(peer);
    expect(await directory()).toEqual([]);
    expect(await links()).toEqual([]);
    // A connection can still label the peer, without restoring the public link.
    expect(await relationship()).toEqual([{ id: scholar }]);
    await db.query("select public.remove_connection($1)", [scholar]);
    expect(await relationship()).toEqual([]);
    expect(await profile(oldUsername)).toEqual([]);

    await viewAs(scholar);
    expect(await profile(oldUsername)).toMatchObject([
      { id: scholar, academic_gpa: "3.8", sat_score: "1240" },
    ]);
  } finally {
    await db.close();
  }
}, 30_000);

it("checks the privacy screen's receipt contract against the 17 synthetic profile roles", async () => {
  const db = new PGlite();
  const roles = [...PUBLIC_ONBOARDING_ROLES, "founder", "admin"];
  const permitted = ["scholar", "scholar-athlete", "transition-youth"];
  const ids = roles.map(() => randomUUID());
  // PostgreSQL JSON serializes timestamps in the same shape as a table-valued RPC.
  const status = async () => privacyStatus((await db.query<{ receipt: unknown }>(
    "select to_jsonb(s) as receipt from public.get_public_profile_privacy_status() s",
  )).rows.map(row => row.receipt));
  const change = async (publish: boolean, version: string | null) => privacyStatus((await db.query<{ receipt: unknown }>(
    "select to_jsonb(s) as receipt from public.set_public_profile_visibility($1, $2) s", [publish, version],
  )).rows.map(row => row.receipt));
  try {
    await installProjections(db);
    expect(new Set(roles).size).toBe(17);
    for (const [index, role] of roles.entries()) {
      await db.query("insert into auth.users values ($1)", [ids[index]]);
      await db.query("insert into profiles (id, role) values ($1, $2)", [ids[index], role]);
    }
    await db.exec("set role authenticated");
    for (const [index, role] of roles.entries()) {
      await db.query("select set_config('test.actor', $1, false)", [ids[index]]);
      const before = await status();
      expect(visibility(before), role).toBe("Private");
      if (!permitted.includes(role)) {
        await expect(change(true, CONSENT_VERSION), role).rejects.toMatchObject({ code: "42501" });
        expect(await status(), role).toEqual(before);
        continue;
      }
      await expect(change(true, "obsolete"), role).rejects.toMatchObject({ code: "42501" });
      const published = await change(true, CONSENT_VERSION);
      const after = await status();
      expect(confirmedChange(before!, published, after, true), role).toBe(true);
      const withdrawn = await change(false, null);
      expect(confirmedChange(after!, withdrawn, await status(), false), role).toBe(true);
      expect(withdrawn?.revoked_at, role).toBeTruthy();
    }
  } finally {
    await db.close();
  }
}, 30_000);
