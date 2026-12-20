import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/scholarships/evidence/route";
import { requireUser } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

type Row = Record<string, unknown>;

const rows: Record<string, Row[]> = {
  profiles: [
    { id: "a", role: "scholar", onboarding_completed: true, grade: "", weighted_gpa: null, gpa: null },
    { id: "b", role: "scholar", onboarding_completed: true, grade: "11", weighted_gpa: 0, gpa: 3.2, unweighted_gpa: 3.4 },
    { id: "c", role: "scholar", onboarding_completed: true, grade: "12", unweighted_gpa: 3.5 },
    { id: "staff", role: "mentor", onboarding_completed: true },
  ],
  learning_credentials: [
    { id: "01", user_id: "a", credential_name: "Service award" },
    { id: "02", user_id: "a", credential_name: "Service award" },
    { id: "03", user_id: "b", credential_name: "B-only credential" },
    { id: "07", user_id: "a", credential_name: "Withdrawn award", course_slug: "withdrawn-course", standing: "withdrawn" },
  ],
  achievement_badges: [{ id: "04", user_id: "b", badge_name: "B-only badge" },
    { id: "08", user_id: "a", badge_name: "Withdrawn course badge", source_type:"course",source_id:"withdrawn-course" }],
  student_activities: [
    { id: "05", student_id: "a", activity_name: "A-only leadership", activity_type: "Leadership" },
    { id: "06", student_id: "b", activity_name: "B-only service", activity_type: "Community Service" },
  ],
};

function session(owner: string | null, currentOwner: string | null = owner) {
  const from = vi.fn((table: string) => {
    let data = rows[table];
    let fields: string[] = [];
    const project = (row: Row) => Object.fromEntries(fields.map(field => [field, row[field]]));
    const query = {
      select: vi.fn((selection: string) => {
        fields = selection.split(",");
        return query;
      }),
      eq: vi.fn((key: string, value: string) => {
        data = data.filter(row => row[key] === value);
        return query;
      }),
      order: vi.fn(() => query),
      limit: vi.fn(async () => ({ data: data.map(project), error: null })),
      maybeSingle: vi.fn(async () => ({ data: data[0] ? project(data[0]) : null, error: null })),
    };
    return query;
  });
  const supabase = { from, rpc: async () => ({data:rows.learning_credentials.filter(row => row.user_id === owner)
    .map(row => ({ standing:"active", standing_version:row.standing==="withdrawn"?1:0,
      standing_since:"2026-12-18T00:00:00Z", ...row }))}), auth: { getUser: async () => ({ data: { user: currentOwner ? { id: currentOwner } : null } }) } };
  vi.mocked(requireUser).mockResolvedValue({ user: owner ? { id: owner } : null, supabase } as unknown as Awaited<ReturnType<typeof requireUser>>);
  return from;
}

function request(owner: string, search = "") {
  return new Request("https://example.invalid/api/scholarships/evidence" + search, {
    headers: { "x-record-owner": owner },
  });
}

describe("private Scholarship Finder evidence", () => {
  it("preserves missing academic values and exposes only the current owner's evidence", async () => {
    session("a");
    const a = await GET(request("a"));
    expect(a.status).toBe(200);
    expect(a.headers.get("cache-control")).toBe("private, no-store");
    expect(await a.json()).toEqual({
      gradeLevel: null,
      reportedGpa: null,
      credentials: ["Service award", "Service award"],
      badges: [],
      leadership: ["A-only leadership"],
      service: [],
    });

    session("b");
    const b = await GET(request("b"));
    expect(await b.json()).toEqual({
      gradeLevel: "11",
      reportedGpa: 0,
      credentials: ["B-only credential"],
      badges: ["B-only badge"],
      leadership: [],
      service: ["B-only service"],
    });
  });

  it("returns the unweighted GPA when the other GPA fields are missing", async () => {
    session("c");
    const response = await GET(request("c"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ gradeLevel: "12", reportedGpa: 3.5 });
  });

  it("denies another account's header, any owner query, and unexpected roles", async () => {
    const from = session("a");
    expect((await GET(request("b"))).status).toBe(403);
    expect((await GET(request("a", "?owner=b"))).status).toBe(400);
    expect(from).not.toHaveBeenCalled();

    session("staff");
    expect((await GET(request("staff"))).status).toBe(403);
    session(null);
    expect((await GET(request("a"))).status).toBe(401);
  });

  it("discards evidence if the session changes before returning the response", async () => {
    session("a", "b");
    const response = await GET(request("a"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Scholarship evidence is unavailable." });
  });
});
