// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { PLAYBOOK_ROLES, ROLE_ALIASES } from "@/lib/roles/registry";

const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");

it("agrees with the migrated authenticated learner predicate, including legacy and conflicting profiles", async () => {
  const db = new PGlite();
  const id = crypto.randomUUID();
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
      grant usage on schema private to authenticated;
      create function auth.uid() returns uuid language sql as $$select '${id}'::uuid$$;
      create table profiles(id uuid primary key, role text, profile_mode text, onboarding_completed boolean);`);
    await db.exec(sql("202608160022_application_workspace_authority_hardening").split("-- Parent workspace")[0]);
    await db.exec(sql("20261118184544_restore_authenticated_learner_policy_helper_execute"));
    const cases: [string | null, string | null, boolean | null][] = [
      ["scholar", "mentor", true], ["family", "scholar", true], ["scholar", "", true],
      ["scholar", null, null], [null, null, true], ["scholar", "student", true],
    ];
    for (const role of [...Object.keys(PLAYBOOK_ROLES), ...Object.keys(ROLE_ALIASES), "Scholar", " scholar ", "admin"]) {
      cases.push([role, null, true], [role, role, false]);
    }
    for (const [role, profile_mode, onboarding_completed] of cases) {
      await db.exec("reset role; delete from profiles;");
      await db.query("insert into profiles values ($1,$2,$3,$4)", [id, role, profile_mode, onboarding_completed]);
      await db.exec("set role authenticated");
      const result = await db.query<{allowed:boolean}>("select private.current_user_is_onboarded_learner() as allowed");
      const data = { role, profile_mode, onboarding_completed };
      const profile = {select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), maybeSingle:async()=>({data})};
      const allowed = await requireLearnerAuthority({from:vi.fn().mockReturnValue(profile)}, id, {requireOnboarding:true})
        .then(() => true, () => false);
      expect(allowed, JSON.stringify(data)).toBe(result.rows[0].allowed);
    }
  } finally { await db.close(); }
}, 30000);
