import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/record/learning/route";
import Certificates from "@/app/certificates/page";
import { snapshotCareerPlan } from "@/components/journey/careerPlan";

const mock = vi.hoisted(() => {
  const user = { id: "learner" };
  const rows: Record<string, unknown[]> = {};
  const router = { replace: vi.fn() };
  const supabase = {
    auth: { getUser: async () => ({ data: { user } }) },
    from(table: string) {
      const result = () => ({ data: rows[table] ?? [], error: null });
      return {
        select() { return this; },
        eq(field: string, id: string) {
          expect(field).toBe(table === "profiles" ? "id" : "user_id");
          expect(id).toBe(user.id);
          return this;
        },
        in() { return this; },
        maybeSingle: async () => ({ data: { id: user.id, is_active: true, role: "scholar", onboarding_completed: true } }),
        order() { return { ...result(), limit: async () => ({...result(),count:result().data.length}) }; },
      };
    },
  };
  return { rows, router, user, supabase };
});
vi.mock("next/navigation", () => ({ useRouter: () => mock.router, usePathname: () => "/certificates", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: mock.supabase }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: async () => mock }));
afterEach(cleanup);

it("keeps an aspiration separate from owner evidence and drops withdrawn proof on a fresh read", async () => {
  const read = async () => {
    const response = await GET(new Request("https://example.invalid/api/record/learning"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    return response.json();
  };
  const goal = snapshotCareerPlan(["Coach", "Team", "Verified completion", "Practice"], 1);
  expect(goal).not.toHaveProperty("credential");
  expect((await read()).credentials).toEqual([]);
  mock.rows.learning_credentials = [{
    id: "cert", course_slug: "budget", credential_name: "Budget basics",
    issued_at: "2026-12-21", evidence: { completed_modules: 1 },
  }];
  mock.rows.achievement_badges = [{ id: "badge", badge_name: "Graduate" }];
  const active = await read();
  expect(active.credentials).toEqual([{ sourceId: "cert", courseSlug: "budget", name: "Budget basics", issuedAt: "2026-12-21" }]);
  expect(active.badges).toEqual([{ sourceId: "badge", name: "Graduate" }]);
  const view = render(<Certificates />);
  expect(await screen.findByText("Verified completion")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Review evidence" }).getAttribute("href")).toBe("/courses/budget");
  view.unmount();

  // Simulate the restricted SELECT result. PostgreSQL policy enforcement is tested separately.
  mock.rows.learning_credentials = [];
  mock.rows.achievement_badges = [];
  expect(await read()).toMatchObject({ credentials: [], badges: [] });
  render(<Certificates />);
  await screen.findByText("Your first credential is still ahead");
  expect(screen.queryByText("Verified completion")).toBeNull();
  expect(screen.queryByText("Budget basics")).toBeNull();
});
