// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/community-partner-verification/route";

const { authenticate, send } = vi.hoisted(() => ({ authenticate: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: authenticate }));
vi.mock("@/lib/email/emailService", () => ({ sendPlaybookEmail: send }));
vi.mock("@/lib/community-partner-verification/policy", () => ({
  buildCommunityPartnerEvidence: () => ({ organizationName: "Fixture" }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Community Partner notice claims", () => {
  it("denies anonymous submissions before storage or notification", async () => {
    const from = vi.fn();
    const rpc = vi.fn();
    authenticate.mockResolvedValue({ user: null, supabase: { from, rpc } });
    expect((await POST()).status).toBe(401);
    expect(from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("does not send or finalize a second notice when the outbox declines a duplicate", async () => {
    for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"]) vi.stubEnv(key, "synthetic");
    const id = "a".repeat(36);
    send.mockResolvedValue({ accepted: ["fixture@example.invalid"], messageId: "fixture" });
    const claims = ["first-claim", null];
    const rpc = vi.fn(async (name: string) => {
      if (name === "get_own_community_verification_documents") {
        return { data: [{ name: `${id}/organization-${id}.pdf` }] };
      }
      if (name === "claim_own_community_verification_notice") return { data: claims.shift() };
      if (name === "finish_own_community_verification_notice") return { data: true };
      throw new Error("Unexpected RPC");
    });
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), upsert: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({ data: { role: "other", onboarding_completed: true } }),
      single: async () => ({ data: { id } }),
    };
    authenticate.mockResolvedValue({ user: { id }, supabase: { from: () => query, rpc } });
    const first = await POST();
    expect(first.status).toBe(202);
    expect(await first.json()).toMatchObject({ reviewNotification: "sent" });
    expect(send).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("finish_own_community_verification_notice", expect.objectContaining({
      requested_id: id, requested_claim: "first-claim", requested_status: "sent",
    }));
    vi.clearAllMocks();
    const response = await POST();
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ reviewNotification: "unchanged" });
    expect(rpc).toHaveBeenCalledWith("claim_own_community_verification_notice", { requested_id: id });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
  });
});
