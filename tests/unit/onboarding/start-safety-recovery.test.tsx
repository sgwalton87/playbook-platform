import { boundedSetup } from "@/lib/onboarding/finishOutcome";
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
  mocks.activate.mockResolvedValue(Response.json({ok:true,role:"scholar",destination:"/dashboard",onboardingCompletedAt:"2026-12-24T06:00:00Z"}));
  mocks.rpc.mockResolvedValue(answer("review"));
});
afterEach(() => { mocks.params.delete("invite"); cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks(); });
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

const completedAt = "2026-12-24T06:00:00Z";
const completed = { id: "fixture", role: "scholar", is_active: true, onboarding_completed: true, onboarding_completed_at: completedAt };
function statusRead(data: unknown) {
  const maybeSingle = vi.fn().mockResolvedValue({ data, error: null });
  const chain = {select: () => chain, eq: () => chain, maybeSingle};
  mocks.from.mockReturnValue(chain);
  return maybeSingle;
}
async function finishSaved() {
  mocks.rpc.mockResolvedValue(answer("accept"));
  await start();
  await click(/Finish \+ Create Profile/);
}
it.each(["response","body"])("reconciles a stalled activation %s without a second POST", async stage => {
  let release!: () => void;
  const delay = new Promise<void>(resolve => { release = resolve; });
  const body = {ok:true, role:"scholar", destination:"/dashboard", onboardingCompletedAt:completedAt};
  mocks.activate.mockImplementation(async () => {
    if (stage === "response") await delay;
    return { ok:true, status:200, json:async () => { await delay; return body; } };
  });
  await finishSaved();
  await tick();
  expect(screen.getByRole("alert").textContent).toMatch(/saved/i);
  expect(mocks.activate.mock.calls[0][1].signal.aborted).toBe(true);
  const read = statusRead(completed);
  await click(/Check setup status/);
  await act(async () => { release(); });
  await tick();
  expect(read).toHaveBeenCalledTimes(1);
  expect(mocks.router.replace).not.toHaveBeenCalled();
  await click(/Open my workspace/);
  expect(mocks.router.replace.mock.calls).toEqual([["/dashboard"]]);
  expect(mocks.activate).toHaveBeenCalledTimes(1);
  expect(calls()).toEqual(["read","read","read"]);
});

it.each([
  {ok:true, onboardingCompletedAt:"2026-02-30T10:00:00Z"},
  {ok:true, onboardingCompletedAt:"2026-12-24T10:00:00"},
  {ok:true, onboardingCompletedAt:"2026-12-24T10:00:00.1234567Z"},
  {}, {ok:false}, {role:"mentor",ok:true}, {ok:true, onboardingCompletedAt:"invalid"},
  {ok:true, activationState:"pending-pbos-activation"},
])("rejects an unconfirmed activation response %j", async overrides => {
  const body = Object.keys(overrides).length ? {role:"scholar",destination:"/dashboard",onboardingCompletedAt:completedAt,...overrides} : {};
  mocks.activate.mockResolvedValue(Response.json(body));
  await finishSaved();
  await tick();
  expect(mocks.router.replace).not.toHaveBeenCalled();
  expect(screen.getByText("Check setup status")).toBeTruthy();
});

it.each([{id:"new"}, {profile_mode:"family"}, {is_active:false}, {onboarding_completed_at:null},
  {onboarding_completed_at:"2026-02-30T10:00:00Z"}, {onboarding_completed_at:"2026-12-24T10:00:00"}])("rejects invalid status %j", async overrides => {
  mocks.activate.mockRejectedValue(new Error("private transport detail"));
  await finishSaved();
  expect(screen.queryByText(/private transport detail/)).toBeNull();
  statusRead({...completed,...overrides});
  await click(/Check setup status/);
  expect(screen.queryByText(/Open my workspace/)).toBeNull();
  expect(mocks.router.replace).not.toHaveBeenCalled();
  expect(mocks.activate).toHaveBeenCalledTimes(1);
});

it("offers draft recovery only after an explicit incomplete status, without retrying activation",async () => {
  mocks.activate.mockRejectedValue(new Error("lost reply"));
  await finishSaved();
  statusRead({...completed, onboarding_completed:false, onboarding_completed_at:null});
  await click(/Check setup status/);
  await click(/Return to my answers/);
  expect(screen.getByText("Finish + Create Profile")).toBeTruthy();
  expect(mocks.activate).toHaveBeenCalledTimes(1);
  expect(calls().every(action => action === "read")).toBe(true);
});

it("does not use a prior completion timestamp after the agreement was withdrawn",async () => {
  mocks.activate.mockRejectedValue(new Error("lost response"));
  await finishSaved();
  mocks.rpc.mockResolvedValue(answer("decline","scholar","22222222-2222-4222-8222-222222222222"));
  statusRead(completed);
  await click(/Check setup status/);
  expect(screen.queryByText("Open my workspace")).toBeNull();
  await click(/Review agreement/);
  expect(check()).toHaveProperty("checked",false);
  expect(mocks.activate).toHaveBeenCalledTimes(1);
  expect(calls().every(action => action === "read")).toBe(true);
});

it("keeps an older setup check from replacing a newer result after timeout", async () => {
  mocks.activate.mockRejectedValue(new Error("lost response"));
  await finishSaved();
  const read = statusRead(completed);
  let release!: () => void;
  read.mockReturnValueOnce(new Promise(resolve => { release = () => resolve({data:completed}); }));
  await click(/Check setup status/);
  await tick();
  statusRead({...completed,onboarding_completed:false,onboarding_completed_at:null});
  await click(/Check setup status/);
  await act(async () => { release(); });
  expect(screen.getByText("Return to my answers")).toBeTruthy();
  expect(screen.queryByText("Open my workspace")).toBeNull();
  expect(mocks.activate).toHaveBeenCalledTimes(1);
});

it("waits for the Scholar to open the workspace after a pending activation", async () => {
  mocks.activate.mockResolvedValue(Response.json({
    ok: true, role: "scholar", destination: "/dashboard", onboardingCompletedAt: completedAt,
    onboardingSubmitted: true, activationState: "pending-pbos-activation",
  }, { status: 202 }));
  await finishSaved();
  await tick();
  expect(screen.getByRole("heading", { name: "Scholar setup" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("Activation is pending.");
  expect(mocks.router.replace).not.toHaveBeenCalled();
  await click(/^Open my workspace$/);
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith("/dashboard");
  expect(mocks.activate).toHaveBeenCalledTimes(1);
});

it("routes a confirmed Scholar only to the canonical workspace", async () => {
  await finishSaved();
  await tick();
  expect(mocks.router.replace.mock.calls).toEqual([["/dashboard"]]);
});

it.each(["family","mentor"] as const)("invitation return after relationship-gated %s setup keeps approval separate",async role=>{
  mocks.params.set("invite","inbox");
  mocks.rpc.mockResolvedValue(answer("accept",role));
  mocks.activate.mockResolvedValue(Response.json({ok:true,role,destination:"/"+role+"-os",onboardingCompletedAt:completedAt,
    activationState:"relationship-gated",onboardingSubmitted:true},{status:202}));
  await start(role);
  await click(/Finish \+ Create Profile/);
  expect(screen.getByRole("status").textContent).toContain("approved relationship");
  expect(mocks.router.replace).not.toHaveBeenCalled();
  await click(/Review my invitations/);
  expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith("/invitations/received");
  expect(mocks.activate).toHaveBeenCalledTimes(1);
});
it("invitation return remains unavailable after an unconfirmed save",async()=>{
  mocks.params.set("invite","inbox");
  mocks.activate.mockResolvedValue(Response.json({ok:false}));
  await finishSaved();
  expect(screen.queryByText("Review my invitations")).toBeNull();
  expect(mocks.router.replace).not.toHaveBeenCalled();
});

it("never starts a setup request after its session was cancelled", async () => {
  const controller = new AbortController();
  controller.abort();
  const send = vi.fn(async () => true);
  await expect(boundedSetup(controller, send)).rejects.toThrow("Setup interrupted");
  expect(send).not.toHaveBeenCalled();
});

it("discards a late success if a request is cancelled during dispatch", async () => {
  const controller = new AbortController();
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  await expect(boundedSetup(controller, async () => {
    controller.abort();
    return true;
  })).rejects.toThrow("Setup interrupted");
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
});

it.each(PUBLIC_ONBOARDING_ROLES)("requires explicit withdrawal of a saved %s acceptance", async role => {
  mocks.rpc.mockResolvedValue(answer("accept", role));
  await start(role);
  expect(screen.queryByRole("button", {name:/Decline and pause/})).toBeNull();
  const withdraw = () => {
    const button = screen.getByRole("button", {name:"Withdraw acceptance"});
    button.focus();
    fireEvent.click(button);
  };
  withdraw();
  expect(screen.getByRole("button", {name:"Keep acceptance"})).toBe(document.activeElement);
  expect(screen.getByRole("button", {name:/Finish/})).toHaveProperty("disabled", true);
  expect(screen.getByText(/earlier receipt stays on file/)).toBeTruthy();
  await click(/Keep acceptance/);
  expect(check()).toHaveProperty("checked", true);
  expect(screen.getByRole("button", {name:/Finish/})).toHaveProperty("disabled", false);
  withdraw();
  expect(calls()).toEqual(["read"]);
  const later = "22222222-2222-4222-8222-222222222222";
  mocks.rpc.mockResolvedValue(answer("decline", role, later));
  await click(/^Confirm withdrawal$/);
  expect(calls()).toEqual(["read","decline","read"]);
  expect(mocks.rpc.mock.calls[1][1]).toMatchObject({expected_role:role, prior_receipt:receipt});
  expect(screen.getByText(new RegExp(later))).toBeTruthy();
  expect(check()).toHaveProperty("checked", false);
  expect(screen.getByRole("button", {name:/Finish/})).toHaveProperty("disabled", true);
  expect(mocks.activate).not.toHaveBeenCalled();
});

it("can pause at withdrawal confirmation without recording a decline", async () => {
  mocks.rpc.mockResolvedValue(answer("accept"));
  await start();
  await click(/^Withdraw acceptance$/);
  await click(/Save and pause/);
  expect(screen.getByText("Setup paused")).toBeTruthy();
  expect(calls()).toEqual(["read"]);
  expect(mocks.activate).not.toHaveBeenCalled();
});

it("rechecks a timed-out withdrawal without replaying it or restoring a late decision", async () => {
  mocks.rpc.mockResolvedValue(answer("accept"));
  await start();
  await click(/^Withdraw acceptance$/);
  const late = stalled();
  mocks.rpc.mockReturnValueOnce(late.promise);
  await click(/^Confirm withdrawal$/);
  await tick();
  expect(screen.getByRole("alert").textContent).toMatch(/may have been saved/);
  await click(/Check agreement again/);
  await act(async () => late.finish(answer("decline","scholar","22222222-2222-4222-8222-222222222222")));
  expect(screen.queryByText("Confirm withdrawal")).toBeNull();
  expect(check()).toHaveProperty("checked", true);
  expect(calls()).toEqual(["read","decline","read"]);
  expect(mocks.activate).not.toHaveBeenCalled();
});
