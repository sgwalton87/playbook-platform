// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { rpc, session } = vi.hoisted(() => ({ rpc: vi.fn(), session: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: session }));
import { GET, PATCH } from "@/app/api/admin/verification/route";

const decision = { requestType: "coach", requestId: "fixture", decision: "approved", notes: "Reviewed" };
function patch(body: string = JSON.stringify(decision)) {
  return PATCH(new NextRequest("https://example.invalid/api/admin/verification", { method: "PATCH", body }));
}

async function check(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  const body = await response.text();
  expect(body).not.toContain("private database detail");
  return JSON.parse(body);
}

beforeEach(() => {
  vi.resetAllMocks();
  session.mockResolvedValue({ user: { id: "reviewer" }, supabase: { rpc } });
});

describe("verification responses", () => {
  it("denies both methods before reading requests or invoking review functions", async () => {
    session.mockResolvedValue({ user: null, supabase: { rpc } });
    await check(await GET(), 401);
    await check(await patch("malformed"), 401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("preserves queue and decision shapes and calls only the governed RPCs", async () => {
    const item = { request_id: "fixture" };
    rpc.mockResolvedValueOnce({ data: [item] }).mockResolvedValueOnce({ data: item });
    expect(await check(await GET(), 200)).toEqual({ requests: [item] });
    expect(await check(await patch(), 200)).toEqual({ review: item });
    expect(rpc).toHaveBeenNthCalledWith(1, "get_verification_review_queue");
    expect(rpc).toHaveBeenNthCalledWith(2, "review_verification_request", {
      requested_type: "coach", requested_id: "fixture", requested_decision: "approved", requested_notes: "Reviewed",
    });
  });

  it.each(["bad JSON", "null", "[]", "{}", JSON.stringify({ ...decision, requestId: ["fixture"] }), JSON.stringify({ ...decision, notes: " " })])(
    "rejects invalid input %# without writing", async body => {
      await check(await patch(body), 400);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("retains the separate Brand Partner workflow", async () => {
    await check(await patch(JSON.stringify({ ...decision, requestType: "brand-partner" })), 409);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([["42501", 403, 403], ["P0002", 400, 404], ["other", 400, 400]] as const)(
    "keeps status mappings and suppresses provider details for %s", async (code, readStatus, writeStatus) => {
      rpc.mockResolvedValue({ error: { code, message: "private database detail" } });
      await check(await GET(), readStatus);
      await check(await patch(), writeStatus);
    },
  );
});
