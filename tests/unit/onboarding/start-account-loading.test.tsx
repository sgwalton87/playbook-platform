import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import StartPage from "@/app/start/page";
import { getOnboardingSteps } from "@/lib/onboarding/engine";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";

const m = vi.hoisted(() => ({
  auth: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn(), profile: vi.fn(),
  from: vi.fn(), save: vi.fn(), rpc: vi.fn(), send: vi.fn(),
  router: { replace: vi.fn() }, params: new URLSearchParams(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => m.router, useSearchParams: () => m.params }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: {
  auth: { getUser: m.auth, onAuthStateChange: m.subscribe }, from: m.from, rpc: m.rpc,
} }));

const user = { id: "synthetic-a" };
const identity = { data: { user }, error: null };
const draft = (role = "scholar", step = 1) => ({
  data: { id: user.id, role, profile_mode: role, onboarding_data: { onboarding_step_index: step } },
  error: null,
});
function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", m.send);
  m.params.set("first", "1");
  m.params.set("role", "scholar");
  m.subscribe.mockReturnValue({ data: { subscription: { unsubscribe: m.unsubscribe } } });
  m.auth.mockResolvedValue(identity);
  m.profile.mockResolvedValue(draft());
  const chain = { select: () => chain, eq: () => chain, maybeSingle: m.profile, upsert: m.save };
  m.from.mockReturnValue(chain);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function start() { await act(async () => { render(<StartPage />); }); }
async function expire() { await act(async () => { await vi.advanceTimersByTimeAsync(121_000); }); }
async function retry() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try loading again" })); });
}
function noWrites() {
  expect(m.save).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.send).not.toHaveBeenCalled();
}
function changed() {
  expect(m.router.replace).toHaveBeenCalledWith("/login");
  expect(screen.queryByRole("button", { name: "Try loading again" })).toBeNull();
  expect(screen.queryByText(/Step 2 of/)).toBeNull();
  noWrites();
}

it.each(PUBLIC_ONBOARDING_ROLES)("rechecks identity and restores only the fresh %s step after timeout", async role => {
  const late = deferred<ReturnType<typeof draft>>();
  m.params.set("role", role);
  m.profile.mockReturnValueOnce(late.promise).mockResolvedValue(draft(role));
  await start();
  await expire();
  expect(screen.getByRole("alert").textContent).toMatch(/saved progress/);
  expect(m.profile).toHaveBeenCalledTimes(1);
  await retry();
  await act(async () => { late.resolve(draft(role, 0)); });
  await expire();
  expect(screen.getByText("Step 2 of " + getOnboardingSteps(role).length)).toBeTruthy();
  expect(m.auth).toHaveBeenCalledTimes(2);
  expect(m.profile).toHaveBeenCalledTimes(2);
  expect(m.router.replace).not.toHaveBeenCalled();
  noWrites();
});

it("ignores a timed out identity even when it resolves after retry", async () => {
  const late = deferred<typeof identity>();
  m.auth.mockReturnValueOnce(late.promise);
  await start();
  await expire();
  expect(m.from).not.toHaveBeenCalled();
  await retry();
  await act(async () => { late.resolve({ ...identity, data: { user: { id: "previous" } } }); });
  expect(m.from).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Step 2 of/)).toBeTruthy();
  noWrites();
});

it("refuses an identity returned with an error and permits a clean reread", async () => {
  m.auth.mockResolvedValueOnce({ data: { user }, error: new Error("private diagnostic") });
  await start();
  expect(m.from).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).not.toContain("private diagnostic");
  await retry();
  expect(screen.getByText(/Step 2 of/)).toBeTruthy();
  noWrites();
});

it("ignores an old identity that arrives after a different sign-in", async () => {
  const late = deferred<typeof identity>();
  m.auth.mockReturnValueOnce(late.promise);
  await start();
  await act(async () => {
    m.subscribe.mock.calls[0][0]("SIGNED_IN", { user: { id: "synthetic-b" } });
    late.resolve(identity);
  });
  expect(m.from).not.toHaveBeenCalled();
  changed();
});

it("blocks a different account on recovery even without a sign-in event", async () => {
  m.profile.mockResolvedValueOnce({ data: null, error: new Error("offline") });
  await start();
  m.auth.mockResolvedValueOnce({ data: { user: { id: "synthetic-b" } } });
  await retry();
  expect(m.from).toHaveBeenCalledTimes(1);
  changed();
});

it("does not revive a profile when sign-out interrupts loading", async () => {
  const late = deferred<ReturnType<typeof draft>>();
  m.profile.mockReturnValueOnce(late.promise);
  await start();
  await act(async () => {
    m.subscribe.mock.calls[0][0]("SIGNED_OUT", null);
    late.resolve(draft());
  });
  await expire();
  changed();
});

it("allows a same-owner refresh while awaiting identity", async () => {
  const late = deferred<typeof identity>();
  m.auth.mockReturnValueOnce(late.promise);
  await start();
  await act(async () => {
    m.subscribe.mock.calls[0][0]("TOKEN_REFRESHED", { user });
    late.resolve(identity);
  });
  expect(screen.getByText(/Step 2 of/)).toBeTruthy();
  noWrites();
});
