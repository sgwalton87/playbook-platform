// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET as catalog } from "@/app/api/learning/courses/route";
import { GET as detail } from "@/app/api/learning/courses/[slug]/route";

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: login }));

const slug = "money-in-the-game";
const completedAt = "2026-01-05T12:00:00Z";
type Row = Record<string, unknown>;

// Supply stored rows to both handlers. Leave all progress calculations to the routes.
function learner(modules: Row[]) {
  const tables: Record<string, Row[]> = {
    learning_courses: [{ slug, status: "published" }],
    learning_modules: modules,
    learning_module_progress: [
      { user_id: "owner", course_slug: slug, module_key: "budget", completed_at: completedAt },
      { user_id: "owner", course_slug: "other", module_key: "saving", completed_at: completedAt },
      { user_id: "peer", course_slug: slug, module_key: "saving", completed_at: completedAt },
    ],
    learning_module_responses: [],
  };
  function from(table: string) {
    let rows = tables[table];
    return {
      select() { return this; },
      eq(key: string, value: string) {
        rows = rows.filter(row => row[key] === value);
        return this;
      },
      in(key: string, values: string[]) {
        rows = rows.filter(row => values.includes(String(row[key])));
        return this;
      },
      order(key: string) {
        rows = [...rows].sort((a, b) => Number(a[key]) - Number(b[key]));
        return this;
      },
      maybeSingle() { return { data: rows[0] ?? null }; },
      get data() { return rows; },
    };
  }
  const rpc = async (name: string, args: { p_expected_owner: string; p_course: string | null }) => {
    expect(name).toBe("read_my_course_credential_standing");
    expect(args.p_expected_owner).toBe("owner");
    expect([null, slug]).toContain(args.p_course);
    return { data: [], error: null };
  };
  return { user: { id: "owner" }, supabase: { from, rpc } };
}

it("keeps credit on the same lesson through insertion, reordering and a change in required status", async () => {
  const budget = { course_slug: slug, module_key: "budget", position: 1, required: true };
  const saving = { course_slug: slug, module_key: "saving", position: 1, required: true };
  const moved = { ...budget, position: 2 };
  const credited = { module_key: "budget", progress: { completed_at: completedAt } };
  const unstarted = { module_key: "saving", progress: null };

  async function check(modules: Row[], expected: Row[], completedModules: number) {
    const session = learner(modules);
    login.mockResolvedValueOnce(session).mockResolvedValueOnce(session);
    const list = await catalog();
    const course = await detail(new NextRequest("https://example.invalid/api/learning/courses/" + slug),
      { params: Promise.resolve({ slug }) });
    expect(list.status).toBe(200);
    expect(course.status).toBe(200);
    expect((await list.json()).courses).toMatchObject([{
      slug, moduleCount: expected.length, completedModules, completed: completedModules === expected.length,
    }]);
    expect((await course.json()).modules).toMatchObject(expected);
  }

  await check([budget], [credited], 1);
  await check([moved, saving], [unstarted, credited], 1);
  await check([{ ...moved, required: false }, saving], [unstarted], 0);
  await check([moved, saving], [unstarted, credited], 1);
});
