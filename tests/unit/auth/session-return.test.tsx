import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SessionGuard from "@/components/auth/SessionGuard";
import { SESSION_ACTIVITY_STORAGE_KEY as key, SESSION_INACTIVITY_LIMIT_MS as limit } from "@/lib/auth/sessionTimeout";

const fixture = vi.hoisted(() => ({
  path: "/admin",
  signOut: vi.fn(),
  getUser: vi.fn(),
  privateRead: vi.fn(),
  signedOut: () => {},
}));
vi.mock("next/navigation", () => ({ usePathname: () => fixture.path }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { auth: {
    signOut: fixture.signOut,
    getUser: fixture.getUser,
    onAuthStateChange: (listener: (event: string, session: null) => void) => {
      fixture.signedOut = () => listener("SIGNED_OUT", null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    },
  } },
}));

function Workspace() {
  fixture.privateRead();
  return <p>Private records</p>;
}

beforeEach(() => {
  vi.useFakeTimers();
  fixture.path = "/admin";
  fixture.getUser.mockResolvedValue({ data: { user: { id: "fixture" } } });
  fixture.signOut.mockReturnValue(new Promise(() => {}));
  localStorage.setItem(key, String(Date.now() - limit));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it.each(["/admin", "/admin/reports", "/dashboard"])("never mounts expired children on reload at %s", async path => {
  fixture.path = path;
  await act(async () => { render(<SessionGuard><Workspace /></SessionGuard>); });
  expect(screen.getByRole("status").textContent).toContain("Session locked");
  expect(fixture.privateRead).not.toHaveBeenCalled();
  expect(fixture.signOut).toHaveBeenCalledTimes(1);
});

it.each(["/login", "/auth/callback", "/reset-password", "/", "/check-email"])("does not renew an idle session via %s", async path => {
  const expired = localStorage.getItem(key);
  fixture.path = path;
  const view = render(<SessionGuard><p>Public</p></SessionGuard>);
  expect(screen.getByText("Public")).toBeTruthy();
  expect(localStorage.getItem(key)).toBe(expired);
  fixture.path = "/admin";
  await act(async () => view.rerender(<SessionGuard><Workspace /></SessionGuard>));
  expect(fixture.privateRead).not.toHaveBeenCalled();
  expect(fixture.signOut).toHaveBeenCalledTimes(1);
});

function visibility() {
  const value = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  return (state: DocumentVisibilityState) => {
    value.mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
  };
}

it.each(["/admin", "/dashboard", "/messages"])("checks identity again before resuming %s", async path => {
  fixture.path = path;
  const change = visibility();
  localStorage.setItem(key, String(Date.now()));
  await act(async () => { render(<SessionGuard><input aria-label="Draft" /></SessionGuard>); });
  const draft = screen.getByRole("textbox") as HTMLInputElement;
  draft.value = "synthetic";
  let finish!: (result: object) => void;
  fixture.getUser.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => change("hidden"));
  expect(screen.queryByRole("textbox")).toBeNull();
  await act(async () => change("visible"));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(fixture.getUser).toHaveBeenCalledTimes(2);
  await act(async () => finish({ data: { user: { id: "fixture" } } }));
  expect(screen.getByRole("textbox")).toHaveProperty("value", "synthetic");
});

it("does not mount private reads when the first check resolves in a background tab", async () => {
  const change = visibility();
  localStorage.setItem(key, String(Date.now()));
  let finish!: (result: object) => void;
  fixture.getUser.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { render(<SessionGuard><Workspace /></SessionGuard>); });
  await act(async () => change("hidden"));
  await act(async () => finish({ data: { user: { id: "fixture" } } }));
  expect(fixture.privateRead).not.toHaveBeenCalled();
  await act(async () => change("visible"));
  expect(fixture.getUser).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Private records")).toBeTruthy();
});

it("leaves the old workspace closed after an offline return", async () => {
  const change = visibility();
  localStorage.setItem(key, String(Date.now()));
  await act(async () => { render(<SessionGuard><Workspace /></SessionGuard>); });
  fixture.getUser.mockRejectedValueOnce(new Error("private failure detail"));
  await act(async () => change("hidden"));
  await act(async () => change("visible"));
  expect(screen.queryByText("Private records")).toBeNull();
  expect(document.body.textContent).not.toContain("private failure detail");
});

it("does not renew idle time through hidden activity", async () => {
  const change = visibility();
  const start = Date.now();
  localStorage.setItem(key, String(start));
  await act(async () => { render(<SessionGuard><Workspace /></SessionGuard>); });
  await act(async () => change("hidden"));
  vi.setSystemTime(start + limit - 500);
  await act(async () => { window.dispatchEvent(new Event("scroll")); });
  expect(localStorage.getItem(key)).toBe(String(start));
  vi.setSystemTime(start + limit);
  await act(async () => change("visible"));
  expect(fixture.signOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Private records")).toBeNull();
});

it.each(["signed-out", "changed-account"])("drops the prior draft on %s after returning", async mode => {
  const change = visibility();
  localStorage.setItem(key, String(Date.now()));
  await act(async () => { render(<SessionGuard><input aria-label="Private draft" /></SessionGuard>); });
  const draft = screen.getByRole("textbox") as HTMLInputElement;
  draft.value = "synthetic";
  await act(async () => change("hidden"));
  fixture.getUser.mockResolvedValueOnce({ data: { user: mode === "signed-out" ? null : { id: "replacement" } } });
  await act(async () => change("visible"));
  expect(draft.isConnected).toBe(false);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(fixture.signOut).not.toHaveBeenCalled();
});

it("does not let a previous check expose a page restored twice from history", async () => {
  localStorage.setItem(key, String(Date.now()));
  await act(async () => { render(<SessionGuard><button>Private action</button></SessionGuard>); });
  const restore = () => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  };
  let first!: (result: object) => void;
  let second!: (result: object) => void;
  fixture.getUser.mockReturnValueOnce(new Promise(resolve => { first = resolve; }))
    .mockReturnValueOnce(new Promise(resolve => { second = resolve; }));
  await act(async () => restore());
  await act(async () => restore());
  await act(async () => first({ data: { user: { id: "fixture" } } }));
  expect(screen.queryByRole("button")).toBeNull();
  await act(async () => second({ data: { user: { id: "fixture" } } }));
  expect(screen.getByRole("button")).toBeTruthy();
  expect(fixture.getUser).toHaveBeenCalledTimes(3);
});

it("offers a safe retry when verification stalls and ignores late success", async () => {
  localStorage.setItem(key, String(Date.now()));
  let finish!: (result: object) => void;
  fixture.getUser.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { render(<SessionGuard><Workspace /></SessionGuard>); });
  await act(async () => vi.advanceTimersByTimeAsync(15000));
  expect(screen.getByRole("button", { name: "Reload to retry" })).toBeTruthy();
  await act(async () => finish({ data: { user: { id: "fixture" } } }));
  expect(fixture.privateRead).not.toHaveBeenCalled();
  expect(fixture.signOut).not.toHaveBeenCalled();
});

it("keeps a stalled sign-out locked without extending the expired clock", async () => {
  const expired = localStorage.getItem(key);
  await act(async () => { render(<SessionGuard><Workspace /></SessionGuard>); });
  await act(async () => vi.advanceTimersByTimeAsync(15000));
  expect(screen.getByRole("button", { name: "Reload to retry" })).toBeTruthy();
  expect(localStorage.getItem(key)).toBe(expired);
  expect(fixture.signOut).toHaveBeenCalledTimes(1);
  expect(fixture.privateRead).not.toHaveBeenCalled();
});

it.each(["idle", "clock rollback", "expired during verification"])(
  "keeps a history-restored workspace locked on %s without a focus or visibility event",
  async scenario => {
    const start = Date.now();
    localStorage.setItem(key, String(start));
    await act(async () => { render(<SessionGuard><input aria-label="Private draft" /></SessionGuard>); });
    const draft = screen.getByRole("textbox") as HTMLInputElement;
    draft.value = "synthetic draft";
    await act(async () => { window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); });
    expect(screen.queryByRole("textbox")).toBeNull();
    const delayed = scenario === "expired during verification";
    let finish!: (result: object) => void;
    if (delayed) fixture.getUser.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    vi.setSystemTime(start + (scenario === "clock rollback" ? -1 : delayed ? limit - 1 : limit));
    await act(async () => { window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
    if (delayed) {
      expect(screen.queryByRole("textbox")).toBeNull();
      vi.setSystemTime(start + limit);
      await act(async () => finish({ data: { user: { id: "fixture" } } }));
    }
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(draft.isConnected).toBe(false);
    expect(screen.getByRole("status").textContent).toContain("Session locked");
    expect(localStorage.getItem(key)).toBe(String(start));
    expect(fixture.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "global" });
  },
);

it("keeps the retry deadline when the SDK signals sign-out before resolving", async () => {
  await act(async () => { render(<SessionGuard><Workspace /></SessionGuard>); });
  await act(async () => fixture.signedOut());
  await act(async () => vi.advanceTimersByTimeAsync(15000));
  expect(screen.getByRole("button", { name: "Reload to retry" })).toBeTruthy();
  expect(fixture.signOut).toHaveBeenCalledTimes(1);
  expect(fixture.privateRead).not.toHaveBeenCalled();
});
