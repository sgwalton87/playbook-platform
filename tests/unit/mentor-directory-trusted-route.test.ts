import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET } from "@/app/api/mentor-directory/route";
import { requireUser } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

it("prioritizes the viewer's current supporters within eligible directory rows", async () => {
  const directory = ["first", "ended", "third", "trusted", "blocked"].map((user_id) => ({
    user_id,
    display_name: user_id,
  }));
  const relationships = [
    { supporter_id: "ended", status: "removed", ended_at: "2026-12-01" },
    { supporter_id: "trusted", status: "active", ended_at: null },
    { supporter_id: "blocked", status: "blocked", ended_at: null },
    { supporter_id: "missing-from-directory", status: "active", ended_at: null },
  ];
  const range = vi.fn().mockResolvedValue({ data: relationships });
  const ownerQuery = vi.fn().mockReturnValue({ order: vi.fn().mockReturnValue({ range }) });
  const from = vi.fn((table: string) => {
    if (table === "support_relationships") return { select: vi.fn().mockReturnValue({ eq: ownerQuery }) };
    return { select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: null }) }),
        or: vi.fn().mockReturnValue({ order: vi.fn().mockResolvedValue({ data: directory }) }),
      }),
    }) };
  });
  vi.mocked(requireUser).mockResolvedValue({ user: { id: "viewer" }, supabase: { from } } as unknown as Awaited<ReturnType<typeof requireUser>>);

  const response = await GET(new NextRequest("http://localhost/api/mentor-directory"));
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(ownerQuery).toHaveBeenCalledWith("scholar_id", "viewer");
  expect((await response.json()).mentors).toEqual([
    { ...directory[3], trustedSupporter: true },
    { ...directory[0], trustedSupporter: false },
    { ...directory[2], trustedSupporter: false },
  ]);
});
