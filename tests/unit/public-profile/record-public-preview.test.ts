import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, requireLearnerAuthority } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  requireLearnerAuthority: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ requireUser }));
vi.mock("@/lib/auth/learner-authority", () => ({ requireLearnerAuthority }));

import { GET } from "../../../app/api/record/public-preview/route";

const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ select }));

function request(query: string, owner = "scholar") {
  return new Request(`https://example.test/api/record/public-preview?${query}`, {
    headers: { "x-record-owner": owner },
  });
}

describe("owner-only public Record preview", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    from.mockImplementation(() => ({ select }));
    select.mockImplementation(() => ({ eq }));
    eq.mockImplementation(() => ({ maybeSingle }));
    requireUser.mockResolvedValue({ user: { id: "scholar" }, supabase: { from } });
    requireLearnerAuthority.mockResolvedValue("scholar");
    maybeSingle.mockResolvedValue({
      data: { sport: "Basketball", position: "Point Guard", privateNote: "synthetic private data" },
      error: null,
    });
  });

  it("returns only selected controlled labels and marks the response private", async () => {
    const response = await GET(request("field=position"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ position: "Point Guard" });
    expect(select).toHaveBeenCalledWith("sport,position");
    expect(eq).toHaveBeenCalledWith("id", "scholar");
    expect(await (await GET(request("field=sport&field=position"))).json())
      .toEqual({ sport: "Basketball", position: "Point Guard" });
    expect(await (await GET(request(""))).json()).toEqual({});
  });

  it("withholds custom text and configured values outside the approved fields", async () => {
    maybeSingle.mockResolvedValueOnce({ data: { sport: "Basketball", position: "Private team name" } });
    expect(await (await GET(request("field=sport&field=position"))).json()).toEqual({ sport: "Basketball" });
    maybeSingle.mockResolvedValueOnce({ data: { sport: "Wrestling", position: "106 lbs" } });
    expect(await (await GET(request("field=position"))).json()).toEqual({});
    maybeSingle.mockResolvedValueOnce({ data: { sport: "constructor", position: "Point Guard" } });
    expect(await (await GET(request("field=sport&field=position"))).json()).toEqual({});
  });

  it("denies anonymous and cross-owner access before fetching any profile", async () => {
    requireUser.mockResolvedValueOnce({ user: null });
    expect((await GET(request("field=sport"))).status).toBe(401);
    expect((await GET(request("field=sport", "another-scholar"))).status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });

  it("rejects off-list fields before reading the source and rechecks learner authority", async () => {
    expect((await GET(request("field=grades"))).status).toBe(400);
    expect(from).not.toHaveBeenCalled();
    requireLearnerAuthority.mockResolvedValueOnce("scholar").mockRejectedValueOnce(new Error("withdrawn"));
    expect((await GET(request("field=sport"))).status).toBe(403);
  });
});
