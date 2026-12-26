import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

const mapping = read("lib/onboarding/supabaseMapping.ts");
const roleSelect = read("components/role-os/RoleSelect.tsx");
const callback = read("app/auth/callback/page.tsx");
const roleRoute = read("app/api/pbos/onboarding/[role]/route.ts");
const scholarRoute = read("app/api/pbos/scholar/onboarding/route.ts");
const migration = read("supabase/migrations/202608160018_profile_authority_hardening.sql");
const completionRepair = read(
  "supabase/migrations/20261021153000_profile_completion_rpc_disambiguation.sql",
);

describe("profile authority hardening", () => {
  it("keeps authority-bearing fields out of client onboarding autosave", () => {
    expect(mapping).not.toContain("role: input.role");
    expect(mapping).not.toContain("profile_mode: input.role");
    expect(mapping).not.toContain("requested_role: input.role");
    expect(mapping).not.toContain("onboarding_completed:");
    expect(mapping).not.toContain("onboarding_completed_at:");
  });

  it("routes durable role creation and role selection through governed RPCs", () => {
    expect(callback).toMatch(/supabase\.rpc\(\s*"initialize_playbook_profile",\s*\{\s*desired_role:\s*role\s*\}\s*\)/);
    expect(callback).not.toContain('.from("profiles").upsert(');
    expect(roleSelect).toContain('rpc("select_playbook_role"');
    expect(roleSelect).not.toContain('.from("profiles").upsert(');
  });

  it("authenticates before parsing or validating onboarding role contracts", () => {
    const requireUserIndex = roleRoute.indexOf("await requireUser()");
    const endpointRoleIndex = roleRoute.indexOf("const endpointRoleRaw");
    const contractIndex = roleRoute.indexOf("getRoleOnboardingCompletionContract(endpointRole)");
    expect(requireUserIndex).toBeGreaterThan(-1);
    expect(endpointRoleIndex).toBeGreaterThan(requireUserIndex);
    expect(contractIndex).toBeGreaterThan(endpointRoleIndex);
    expect(roleRoute).toContain('return NextResponse.json({ error: "Authentication required." }, { status: 401 })');
  });

  it("routes every onboarding-completion mutation through the governed RPC", () => {
    expect(roleRoute).toContain('rpc("complete_playbook_onboarding"');
    expect(scholarRoute).toContain('rpc("complete_playbook_onboarding"');
    expect(roleRoute).not.toContain('.update({ verification_status: "pending" })');
    expect(roleRoute).not.toContain('.update({ onboarding_completed: true');
    expect(scholarRoute).not.toContain('.update({ onboarding_completed: true');
  });

  it("revokes broad profile authority and protects reward/admin columns", () => {
    expect(migration).toContain("revoke insert, update, delete on public.profiles from authenticated");
    for (const field of [
      "role",
      "profile_mode",
      "requested_role",
      "verification_status",
      "onboarding_completed",
      "is_admin",
      "coin_balance",
      "xp",
      "level",
      "streak",
      "badges",
    ]) {
      const safeGrantSection = migration.split("grant update (")[1]?.split(") on public.profiles")[0] || "";
      expect(safeGrantSection).not.toMatch(new RegExp(`(^|\\W)${field}(\\W|$)`));
    }
  });

  it("disambiguates governed completion status without widening execution authority", () => {
    expect(completionRepair).toContain("update public.profiles as profile");
    expect(completionRepair).toContain("profile.verification_status is distinct from 'approved'");
    expect(completionRepair).toContain("else profile.verification_status");
    expect(completionRepair).toContain(
      "revoke all on function private.complete_playbook_onboarding(text, boolean)",
    );
    expect(completionRepair).toContain(
      "grant execute on function private.complete_playbook_onboarding(text, boolean)",
    );
  });
});
