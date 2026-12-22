// @vitest-environment node
import { execFileSync } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";
import { workshopActor } from "@/lib/money-lab/authority";

const fixture = vi.hoisted(() => ({ active: null as boolean | null, role: "admin" }));
vi.mock("@/lib/supabase/server", () => ({
  requireUser: async () => ({
    user: { id: "fixture" },
    supabase: {
      from(table: string) {
        const query = {
          select: () => query,
          eq: () => query,
          maybeSingle: async () => ({
            data: table === "profiles"
              ? { role: fixture.role, is_active: fixture.active, onboarding_completed: true }
              : { slug: "college-application-playbook" },
          }),
        };
        return query;
      },
    },
  }),
}));

afterEach(() => { vi.unstubAllEnvs(); });

it.each(["admin", "founder", "scholar"])("requires explicit activation for %s on every request", async role => {
  vi.stubEnv("NEXT_PUBLIC_MONEY_LAB_ENABLED", "enabled");
  fixture.role = role;
  fixture.active = true;
  expect(await workshopActor()).toMatchObject({ host: role !== "scholar" });
  for (const active of [null, false]) {
    fixture.active = active;
    expect(await workshopActor()).toBeNull();
  }
});

it("retains the prior room and checks activation after the SQL upgrade", () => {
  const result = execFileSync(process.execPath, ["tests/money-lab/rooms.mjs"], { encoding: "utf8" });
  expect(result).toContain("PASS PostgreSQL migration");
}, 60000);
