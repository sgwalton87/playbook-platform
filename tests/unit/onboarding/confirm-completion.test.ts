import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { getRoleOnboardingCompletionContract } from "@/lib/onboarding/completionRegistry";
import { COMMUNITY_POLICY_VERSION } from "@/lib/trust/communityStandards";
import { POST as partner } from "@/app/api/pbos/onboarding/community-partner/route";
import { POST as dispatch } from "@/app/api/pbos/onboarding/[role]/route";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: auth }));
vi.mock("@/app/api/pbos/scholar/onboarding/route", () => ({ POST: vi.fn() }));

const receipt = "11111111-1111-4111-8111-111111111111";
const stamp = { onboarding_completed_at: "2026-12-26T10:00:00.000011Z", verification_status: "pending" };
function fixture(role = "other") {
  const initial = { id: "synthetic", role, profile_mode: role };
  const after = { ...initial, ...stamp, onboarding_completed: true, onboarding_completed_at: "2026-12-26T02:00:00.000011-08:00" };
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: initial, error: null }),
    single: vi.fn().mockResolvedValue({ data: after, error: null }),
  };
  const read = { owner: initial.id, role, version: COMMUNITY_POLICY_VERSION, receipt, decision: "accept", at: "2026-12-24T12:00:00Z" };
  const complete = vi.fn().mockResolvedValue({ data: [stamp], error: null });
  const rpc = vi.fn((name: string, args: unknown) => name === "onboarding_safety_choice"
    ? Promise.resolve({ data: read, error: null }) : complete(name, args));
  auth.mockResolvedValue({ user: { id: initial.id }, supabase: { from: () => query, rpc } });
  return { initial, after, query, complete, rpc, read };
}
function request(path = "/api/pbos/onboarding/community-partner") {
  return new NextRequest("http://localhost" + path, { method: "POST", headers: { "X-Playbook-Safety-Receipt": receipt } });
}
const governed = PUBLIC_ONBOARDING_ROLES.filter(role => getRoleOnboardingCompletionContract(role).state !== "implemented");
it.each(governed)("returns the pending %s destination only after a matching owner readback", async role => {
  const { complete, rpc, query } = fixture(role);
  const contract = getRoleOnboardingCompletionContract(role);
  const response = await (role === "other" ? partner : dispatch)(request(contract.endpoint));
  expect(response.status).toBe(202);
  expect(await response.json()).toMatchObject({ ok: true, role, activationState: contract.state, destination: contract.destination });
  expect(rpc.mock.calls.map(([name]) => name)).toEqual(["onboarding_safety_choice", "complete_playbook_onboarding"]);
  expect(complete).toHaveBeenCalledExactlyOnceWith("complete_playbook_onboarding", { expected_role: role, mark_verification_pending: true });
  expect(query.eq.mock.calls).toEqual([["id", "synthetic"], ["id", "synthetic"]]);
  expect(response.headers.get("cache-control")).toContain("no-store");
});

it.each([[], [stamp, stamp], [{ ...stamp, onboarding_completed_at: "2026-02-30T12:00:00Z" }], null])(
  "withholds success when the completion RPC is ambiguous %#", async data => {
    const { complete } = fixture();
    complete.mockResolvedValue({ data, error: null });
    const response = await partner(request());
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("destination");
    expect(complete).toHaveBeenCalledTimes(1);
  });
it.each([{ id: "another" }, { profile_mode: "mentor" }, { onboarding_completed: false },
  { verification_status: "approved" }, { onboarding_completed_at: "2026-12-26T10:00:00.000012Z" }])(
  "withholds a mismatched Community Partner result %j", async change => {
    const { after, complete } = fixture();
    Object.assign(after, change);
    const response = await partner(request());
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("destination");
    expect(complete).toHaveBeenCalledTimes(1);
  });

it("does not echo private database details in errors", async () => {
  const { complete } = fixture();
  complete.mockResolvedValue({ error: { message: "fixture-internal-diagnostic" } });
  const response = await partner(request());
  expect(await response.text()).not.toContain("fixture-internal");
  expect(response.headers.get("cache-control")).toContain("no-store");
});
it("rejects another account before reading its safety decision", async () => {
  const { initial, rpc } = fixture();
  initial.id = "different";
  expect((await partner(request())).status).toBe(409);
  expect(rpc).not.toHaveBeenCalled();
});
it("stops before completion on a withdrawn decision", async () => {
  const { read, complete } = fixture();
  read.decision = "decline";
  expect((await partner(request())).status).toBe(409);
  expect(complete).not.toHaveBeenCalled();
});
it("authenticates before role resolution", async () => {
  auth.mockResolvedValue({ user: null });
  const response = await dispatch(request("/api/pbos/onboarding/unknown"));
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toContain("no-store");
});

it("retains separate activation even for an already approved profile", async () => {
  const { complete, after } = fixture();
  complete.mockResolvedValue({ data: [{ ...stamp, verification_status: "approved" }], error: null });
  after.verification_status = "approved";
  const response = await partner(request());
  expect(response.status).toBe(202);
  expect(await response.json()).toMatchObject({ activationState: "authority-pending" });
});
it("does not substitute Scholar for an empty profile role", async () => {
  const { initial, rpc } = fixture("scholar");
  initial.role = initial.profile_mode = "";
  const response = await dispatch(request("/api/pbos/onboarding/scholar"));
  expect(response.ok).toBe(false);
  expect(rpc).not.toHaveBeenCalled();
});
