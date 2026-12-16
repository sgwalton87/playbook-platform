// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { PLAYBOOK_ROLES, ROLE_ALIASES } from "@/lib/roles/registry";

const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const converge = migration("20261215202000_learner_role_convergence");

it("converges an existing legacy helper without changing grants, identity or stored roles", async () => {
  const db = new PGlite();
  const id = crypto.randomUUID();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      grant usage on schema private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select '${id}'::uuid $$;
      create table profiles(id uuid primary key, role text, profile_mode text,
        requested_role text, onboarding_completed boolean);
      insert into profiles values(auth.uid(),'mentor','student','scholar',true);
    `);
    await db.exec(migration("202608160022_application_workspace_authority_hardening").split("-- Parent workspace")[0]);
    await db.exec(migration("20261118184544_restore_authenticated_learner_policy_helper_execute"));
    // Exercise an upgrade as well as a second application on an already strict database.
    await db.exec(`create or replace function private.current_user_is_onboarded_learner()
      returns boolean language sql stable security definer set search_path = '' as $$
        select exists (select 1 from public.profiles where id=auth.uid()
          and profile_mode in ('student','scholar') and onboarding_completed is true)
      $$;`);
    const metadata = async () => (await db.query(`select oid, proacl::text,
      has_function_privilege('anon',oid,'EXECUTE') as anonymous,
      has_function_privilege('authenticated',oid,'EXECUTE') as signed_in
      from pg_proc where oid='private.current_user_is_onboarded_learner()'::regprocedure`)).rows;
    const decision = async () => {
      await db.exec("set role authenticated");
      try {
        return (await db.query<{ allowed: boolean }>("select private.current_user_is_onboarded_learner() as allowed")).rows[0].allowed;
      } finally {
        await db.exec("reset role");
      }
    };
    const prior = await metadata();
    expect(prior).toMatchObject([{ anonymous: false, signed_in: true }]);
    expect(await decision()).toBe(true);
    for (let pass = 0; pass < 2; pass++) {
      await db.exec(converge);
      expect(await metadata()).toEqual(prior);
      expect(await decision()).toBe(false);
      expect((await db.query("select profile_mode from profiles")).rows).toEqual([{profile_mode:"student"}]);
    }

    const learners = new Set(["scholar", "scholar-athlete", "transition-youth"]);
    for (const mode of [...Object.keys(PLAYBOOK_ROLES), ...Object.keys(ROLE_ALIASES), " Scholar ", "", null]) {
      for (const complete of [true, false]) {
        const data = { role: "scholar", profile_mode: mode, onboarding_completed: complete };
        await db.query("update profiles set role=$1, profile_mode=$2, onboarding_completed=$3",
          [data.role, mode, complete]);
        const profile = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: async () => ({data}) };
        const app = await requireLearnerAuthority({ from: vi.fn().mockReturnValue(profile) }, id, {requireOnboarding:true})
          .then(() => true, () => false);
        const expected = complete && learners.has(mode ?? data.role);
        expect([app, await decision()], JSON.stringify(data)).toEqual([expected, expected]);
      }
    }
    await db.exec("update profiles set role=null,profile_mode=null,onboarding_completed=true");
    expect(await decision()).toBe(false);
    await db.exec("revoke execute on function private.current_user_is_onboarded_learner() from authenticated");
    await expect(db.exec(converge)).rejects.toThrow(/Review the existing private learner helper/);
  } finally {
    await db.close();
  }
}, 30000);
