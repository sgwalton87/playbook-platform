// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, "utf8");

it.each(["extensions", "public"])("creates revocable shares with pgcrypto in %s", async schema => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const owner = randomUUID();
  const other = randomUUID();
  const signIn = async (id: string) => {
    await db.exec("reset role; set role authenticated");
    await db.query("select set_config('test.uid', $1, false)", [id]);
  };
  const create = (packet = { include_bio: true }) =>
    db.query<{ share_id: string }>("select * from public.create_nil_media_kit_share($1)", [packet]);
  const resolve = async (id: string) =>
    (await db.query("select scholar from public.resolve_portfolio_share($1)", [id])).rows;
  const revoke = async (id: string) =>
    (await db.query("select public.revoke_portfolio_share($1) as revoked", [id])).rows;
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      create schema extensions;
      create extension pgcrypto with schema ${schema};
      grant usage on schema private, auth to authenticated, anon;
      create function auth.uid() returns uuid language sql as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table auth.users (id uuid primary key, banned_until timestamptz);
      create function private.user_block_exists(uuid, uuid) returns boolean language sql as
        $$ select coalesce($1 = nullif(current_setting('test.blocked',true),'')::uuid,false) $$;
      create table profiles (
        is_active boolean default true,
        id uuid primary key, role text, profile_mode text, onboarding_completed boolean,
        full_name text, username text, bio text, avatar_url text, cover_url text,
        nil_instagram text, instagram text, nil_tiktok text, tiktok text,
        nil_twitter text, twitter text, nil_brand_interests text[]
      );
      create table athlete_profiles (
        id uuid, scholar_id uuid, sport text, "position" text, secondary_position text,
        graduation_year integer, highlight_url text
      );
      create table portfolio_shares (
        share_id text primary key, scholar_id uuid, scholar_name text, target_use text,
        packet jsonb, status text, expires_at timestamptz, created_at timestamptz default now(),
        revoked_at timestamptz, updated_at timestamptz
      );
    `);
    await db.query(`insert into profiles (id, role, onboarding_completed, full_name, bio, instagram)
      values ($1, 'scholar', true, 'Maple', 'Artist', 'private'), ($2, 'mentor', true, 'Pine', null, null)`,
      [owner, other]);
    await db.exec(migration("202608160069_governed_portfolio_nil_media_kit"));
    const authority = migration("202608160022_application_workspace_authority_hardening");
    await db.exec(authority.split("-- Parent workspace:")[0]);
    await db.query("insert into auth.users(id) values ($1), ($2)", [owner, other]);
    await db.exec("grant execute on function private.current_user_is_onboarded_learner() to authenticated");
    await db.exec(migration("20261215202000_learner_role_convergence"));
    await db.exec(migration("20261216212200_portfolio_block_withdrawal"));
    await db.exec(migration("20261222150000_optional_media_summary"));
    // Reuse the current account predicate without unrelated Record triggers.
    await db.exec(migration("20261226162500_active_record_publication").split("-- Retire")[0]);
    const privileges = async () => (await db.query(`
      select oid, proowner, proacl, prosecdef, proconfig
      from pg_proc where oid in ('private.create_nil_media_kit_share(jsonb,timestamptz)'::regprocedure,
        'private.resolve_portfolio_share(text)'::regprocedure) order by oid
    `)).rows;
    const before = await privileges();
    await db.exec(migration("20261216180000_portfolio_share_creation"));
    await db.exec(migration("20261222092000_media_kit_random_source"));
    await db.exec(migration("20261226164000_media_kit_owner_access"));
    expect(await privileges()).toEqual(before);

    await signIn(owner);
    const [{ share_id: id }] = (await create()).rows;
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(await resolve(id)).toEqual([{ scholar: { displayName: "Maple", bio: "Artist" } }]);
    await expect(db.query("select * from public.create_nil_media_kit_share($1, now())", [
      { include_bio: true },
    ])).rejects.toMatchObject({ code: "22023" });
    await expect(create({ include_bio: false })).rejects.toMatchObject({ code: "22023" });
    await expect(db.exec("insert into portfolio_shares default values")).rejects.toMatchObject({ code: "42501" });
    await signIn(other);
    await expect(create()).rejects.toMatchObject({ code: "42501" });
    expect(await revoke(id)).toEqual([{ revoked: false }]);
    await db.exec("reset role; reset test.uid; set role anon");
    await expect(create()).rejects.toMatchObject({ code: "42501" });
    expect(await resolve(id)).toHaveLength(1);
    await signIn(owner);
    expect(await revoke(id)).toEqual([{ revoked: true }]);
    expect(await resolve(id)).toEqual([]);

    const [{ share_id: second }] = (await create()).rows;
    expect(second).not.toBe(id);
    await db.exec("reset role");
    await db.query("update portfolio_shares set expires_at = now() where share_id = $1", [second]);
    await db.exec("reset test.uid; set role anon");
    expect(await resolve(second)).toEqual([]);

    await signIn(owner);
    const [{ share_id: third }] = (await create()).rows;
    await signIn(other);
    await db.query("select set_config('test.blocked', $1, false)", [other]);
    expect(await resolve(third)).toEqual([]);
    await db.exec("reset test.blocked");
    expect(await resolve(third)).toHaveLength(1);

    const changeOwner = async (fields: string) => {
      await db.exec("reset role");
      await db.query("update profiles set " + fields + " where id=$1", [owner]);
      await signIn(owner);
    };
    await signIn(owner);
    await changeOwner("profile_mode='scholar'");
    expect(await resolve(third)).toHaveLength(1);
    for (const fields of ["is_active=false", "is_active=null", "onboarding_completed=false",
      "role='founder', profile_mode='scholar'", "role='admin', profile_mode='scholar'"]) {
      const [{ share_id: prior }] = (await create()).rows;
      expect(await resolve(prior)).toHaveLength(1);
      await changeOwner(fields);
      await expect(create()).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role; reset test.uid; set role anon");
      expect(await resolve(prior)).toEqual([]);
      await changeOwner("role='scholar', profile_mode=null, onboarding_completed=true, is_active=true");
      expect(await resolve(prior)).toEqual([]);
    }

    const [{ share_id: fourth }] = (await create()).rows;
    await changeOwner("profile_mode='transition-youth'");
    expect(await resolve(fourth)).toEqual([]);
    const [{ share_id: fifth }] = (await create()).rows;
    await db.exec("reset role");
    await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1", [owner]);
    await signIn(owner);
    await expect(create()).rejects.toMatchObject({ code: "42501" });
    await db.exec("reset role; reset test.uid; set role anon");
    expect(await resolve(fifth)).toEqual([]);
    await signIn(owner);
    expect(await revoke(fifth)).toEqual([{ revoked: true }]);
  } finally {
    await db.close();
  }
}, 20_000);
