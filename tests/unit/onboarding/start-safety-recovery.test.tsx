import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import StartPage from "@/app/start/page";
import { getOnboardingSteps } from "@/lib/onboarding/engine";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { COMMUNITY_POLICY_VERSION } from "@/lib/trust/communityStandards";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), write: vi.fn(), activate: vi.fn(),
  router: { replace: vi.fn() }, params: new URLSearchParams(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, useSearchParams: () => mocks.params }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: {
  from: mocks.from, rpc: mocks.rpc, auth: {
    getUser: async () => ({ data: { user: { id: "fixture" } } }),
    onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}),
  },
} }));

const receipt = "11111111-1111-4111-8111-111111111111";
function answer(decision: "accept" | "decline" | "review", role = "scholar", id = receipt) {
  return { error: null, data: { decision, role, owner: "fixture", version: COMMUNITY_POLICY_VERSION,
    at: decision === "review" ? null : "2026-12-24T04:00:00Z", receipt: decision === "review" ? null : id } };
}
function stalled() {
  let finish!: (response: ReturnType<typeof answer>) => void;
  const promise = new Promise<ReturnType<typeof answer>>(resolve => { finish = resolve; });
  return { promise, finish };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", mocks.activate);
  mocks.write.mockResolvedValue({error:null});
  mocks.activate.mockResolvedValue(Response.json({destination:"/dashboard"}));
  mocks.rpc.mockResolvedValue(answer("review"));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks(); });
async function start(role: typeof PUBLIC_ONBOARDING_ROLES[number] = "scholar") {
  mocks.params.set("role", role);
  mocks.params.set("first", "1");
  const profile = { id:"fixture", role, profile_mode: role, full_name:"Test User",
    onboarding_data:{ onboarding_step_index: getOnboardingSteps(role).length - 1 } };
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({data:profile}), upsert:mocks.write };
  mocks.from.mockReturnValue(chain);
  await act(async () => { render(<StartPage />); });
}
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(121000); }); };
const calls = () => mocks.rpc.mock.calls.map(([, input]) => input.choice);
async function click(name: RegExp) {
  await act(async () => { fireEvent.click(screen.getByRole("button", {name})); });
}
const check = () => screen.getByRole("checkbox", { name:/I have read and agree/i });
async function choose(choice: "accept" | "decline") {
  if (choice === "accept") fireEvent.click(check());
  await click(choice === "accept" ? /Finish \+ Create Profile/ : /Decline and pause/);
}

it.each(PUBLIC_ONBOARDING_ROLES)("recovers a stalled %s agreement read without stale acceptance", async role => {
  const late = stalled();
  mocks.rpc.mockReturnValueOnce(late.promise).mockResolvedValue(answer("review", role));
  await start(role);
  expect(screen.getByText("Checking your saved choice…")).toBeTruthy();
  await tick();
  await click(/Check agreement again/);
  await act(async () => { late.finish(answer("accept", role)); });
  expect(check()).toHaveProperty("checked", false);
  expect(calls()).toEqual(["read","read"]);
  expect(mocks.activate).not.toHaveBeenCalled();
});

it.each(["accept","decline"] as const)("reconciles an uncertain %s with a read only", async choice => {
  await start();
  const late = stalled();
  mocks.rpc.mockReturnValueOnce(late.promise).mockResolvedValue(answer(choice));
  await choose(choice);
  await tick();
  expect(screen.getByRole("alert").textContent).toMatch(/may have been saved/);
  await click(/Check agreement again/);
  await act(async () => { late.finish(answer(choice)); });
  expect(calls()).toEqual(["read",choice,"read"]);
  expect(check()).toHaveProperty("checked", choice === "accept");
  expect(mocks.activate).not.toHaveBeenCalled();
  expect(mocks.write).not.toHaveBeenCalled();
});

it.each(["accept","decline"] as const)("blocks conflicting readback after %s", async choice => {
  await start();
  mocks.rpc.mockResolvedValueOnce(answer(choice)).mockResolvedValue(answer(choice,"scholar","22222222-2222-4222-8222-222222222222"));
  await choose(choice);
  expect(calls()).toEqual(["read",choice,"read"]);
  expect(screen.getByRole("alert").textContent).toMatch(/may have been saved/);
  expect(mocks.write).not.toHaveBeenCalled();
  expect(mocks.activate).not.toHaveBeenCalled();
});

it("checks an existing receipt on Finish without replaying a decision", async () => {
  mocks.rpc.mockResolvedValue(answer("accept"));
  await start();
  await click(/Finish \+ Create Profile/);
  expect(calls()).toEqual(["read","read"]);
  expect(mocks.activate).toHaveBeenCalledTimes(1);
  expect(mocks.activate.mock.calls[0][1].headers["X-Playbook-Safety-Receipt"]).toBe(receipt);
});
