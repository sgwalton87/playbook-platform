// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
import { PUBLIC_ONBOARDING_ROLES, ROLE_ALIASES } from "@/lib/roles/registry";

const migration = (name: string) => readFileSync("supabase/migrations/" + name, "utf8");
const authority = migration("202608160018_profile_authority_hardening.sql");
function selectionFunction(schema: "public" | "private") {
  const prefix = "create or replace function " + schema + ".select_playbook_role(";
  const start = authority.indexOf(prefix);
  const end = authority.indexOf("$$;", start);
  if (start < 0 || end < 0) throw new Error("Selection function unavailable");
  return authority.slice(start, end + 3);
}

it("persists the requested pathway for the fixture owner only and locks completed setup", async () => {
  const db = new PGlite();
  try {
    // Only the actual selector functions and hardened role normalizer are under test.
    // The auth identity, grants and table are a disposable fixture, not hosted RLS.
    await db.exec(`
      create schema auth;
      create schema private;
      create role anon;
      create role authenticated;
      create function auth.uid() returns uuid language sql as
        $$ select '11111111-1111-4111-8111-111111111111'::uuid $$;
      create table public.profiles(
        id uuid primary key, is_active boolean default true, is_admin boolean default false, role text, profile_mode text, requested_role text,
        school text, date_of_birth date, onboarding_data jsonb, onboarding_completed_at timestamptz,
        community_safety_agreed boolean, community_safety_agreed_at timestamptz, community_safety_policy_version text,
        onboarding_completed boolean default false, verification_status text,
        verification_requested_at timestamptz, verification_expires_at timestamptz,
        verified_at timestamptz, verified_by uuid, updated_at timestamptz
      );
      insert into public.profiles(id,role,profile_mode,verification_status) values
        (auth.uid(),'family','family','approved'),
        ('22222222-2222-4222-8222-222222222222','coach','coach','approved');
      ${migration("202608160020_profile_role_alias_hardening.sql")}
      ${selectionFunction("private")}
      ${selectionFunction("public")}
      grant usage on schema private to authenticated;
      revoke all on function public.select_playbook_role(text) from public, anon;
      grant execute on function public.select_playbook_role(text) to authenticated;
      ${migration("20261224001500_onboarding_safety_choice.sql")}
      ${migration("20261226021000_profile_selection_role_disambiguation.sql")}
      ${migration("20261226221500_active_role_selection.sql")}
    `);
    const choose = async (role: string) => {
      await db.exec("set role authenticated");
      try {
        return (await db.query("select public.select_playbook_role($1) as chosen", [role])).rows[0];
      } finally { await db.exec("reset role"); }
    };
    expect((await db.query("select has_function_privilege('anon','private.select_playbook_role(text)','EXECUTE') as allowed")).rows)
      .toEqual([{allowed:false}]);
    for (const fields of [
      "is_active=false", "is_active=null", "is_admin=true", "is_admin=null",
      "role=' Admin '", "role='FOUNDER'", "onboarding_completed=null", "profile_mode='unsupported'",
    ]) {
      await db.exec("update profiles set " + fields + " where id=auth.uid()");
      const snapshot = () => db.query("select to_jsonb(p) as saved from profiles p where id=auth.uid()");
      const before = await snapshot();
      for (const role of ["scholar", "family"]) {
        await expect(choose(role), fields).rejects.toMatchObject({code:"42501"});
        expect((await snapshot()).rows).toEqual(before.rows);
      }
      await db.exec("update profiles set is_active=true,is_admin=false,role='family',profile_mode='family',onboarding_completed=false where id=auth.uid()");
    }
    for (const [alias, role] of Object.entries(ROLE_ALIASES)) {
      await db.query("update profiles set role=$1,profile_mode=$1,onboarding_completed=true where id=auth.uid()", [alias]);
      expect(await choose(role)).toEqual({chosen:role});
      expect((await db.query("select role,verification_status from profiles where id=auth.uid()")).rows)
        .toEqual([{role:alias,verification_status:"approved"}]);
    }
    await db.exec("update profiles set role='family',profile_mode='family',onboarding_completed=false where id=auth.uid()");
    expect(await choose("family")).toEqual({chosen:"family"});
    expect((await db.query("select verification_status from profiles where id = auth.uid()")).rows)
      .toEqual([{verification_status:"approved"}]);
    for (const role of PUBLIC_ONBOARDING_ROLES) {
      expect(await choose(role)).toEqual({chosen: role});
      const owner = await db.query("select role,profile_mode,requested_role,verification_status from profiles where id = auth.uid()");
      expect(owner.rows).toEqual([{ role, profile_mode: role, requested_role: role, verification_status: "email_confirmed" }]);
    }
    await expect(choose("admin")).rejects.toMatchObject({code: "22023"});
    for (const role of PUBLIC_ONBOARDING_ROLES) {
      await db.query("update profiles set role=$1,profile_mode=$1,requested_role=$1,verification_status='approved',onboarding_completed=true,updated_at=null where id=auth.uid()", [role]);
      expect(await choose(role)).toEqual({chosen:role});
      await expect(choose(role === "scholar" ? "family" : "scholar")).rejects.toMatchObject({code:"42501"});
      const saved = await db.query("select role,verification_status,updated_at from profiles where id=auth.uid()");
      expect(saved.rows).toEqual([{role,verification_status:"approved",updated_at:null}]);
    }
    const peer = await db.query("select role,verification_status from profiles where id <> auth.uid()");
    expect(peer.rows).toEqual([{ role: "coach", verification_status: "approved" }]);
  } finally { await db.close(); }
}, 30000);
