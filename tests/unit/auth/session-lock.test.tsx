import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SessionGuard from "@/components/auth/SessionGuard";
import { SESSION_ACTIVITY_STORAGE_KEY, SESSION_INACTIVITY_LIMIT_MS } from "@/lib/auth/sessionTimeout";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { auth: {
    signOut,
    getUser: async () => ({ data: { user: { id: "fixture" } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
  } },
}));

beforeEach(async () => {
  vi.useFakeTimers();
  await act(async () => { render(<SessionGuard><p>Private workspace</p></SessionGuard>); });
  expect(screen.getByText("Private workspace")).toBeTruthy();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("locks before the server responds and ignores subsequent activity", async () => {
  signOut.mockReturnValueOnce(new Promise(() => {}));
  const last = localStorage.getItem(SESSION_ACTIVITY_STORAGE_KEY);
  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_INACTIVITY_LIMIT_MS); });
  expect(screen.queryByText("Private workspace")).toBeNull();
  fireEvent.keyDown(window, { key: "Enter" });
  expect(localStorage.getItem(SESSION_ACTIVITY_STORAGE_KEY)).toBe(last);
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "global" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("does not extend an expired session when a background timer is delayed", () => {
  signOut.mockReturnValueOnce(new Promise(() => {}));
  vi.setSystemTime(Date.now() + SESSION_INACTIVITY_LIMIT_MS + 1);
  fireEvent.pointerDown(window);
  expect(screen.queryByText("Private workspace")).toBeNull();
  expect(signOut).toHaveBeenCalledTimes(1);
});

it.each(["returned", "thrown"])("stays locked on %s sign-out failures", async mode => {
  const error = new Error("private provider detail");
  if (mode === "returned") signOut.mockResolvedValue({ error });
  else signOut.mockRejectedValue(error);
  const last = localStorage.getItem(SESSION_ACTIVITY_STORAGE_KEY);
  await act(async () => { await vi.advanceTimersByTimeAsync(SESSION_INACTIVITY_LIMIT_MS); });
  expect(signOut.mock.calls).toEqual([[{ scope: "global" }], [{ scope: "local" }]]);
  expect(screen.getByRole("status").textContent).toContain("couldn’t confirm sign-out");
  expect(document.body.textContent).not.toContain(error.message);
  expect(screen.queryByText("Private workspace")).toBeNull();
  expect(localStorage.getItem(SESSION_ACTIVITY_STORAGE_KEY)).toBe(last);
});

it("still extends a session during the warning period", async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(241000); });
  fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(61000); });
  expect(screen.getByText("Private workspace")).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(signOut).not.toHaveBeenCalled();
});

it("locks on a future timestamp restored after the device clock moves back", async () => {
  cleanup();
  signOut.mockReturnValueOnce(new Promise(() => {}));
  localStorage.setItem(SESSION_ACTIVITY_STORAGE_KEY, String(Date.now() + 3600000));
  await act(async () => { render(<SessionGuard><p>Private workspace</p></SessionGuard>); });
  expect(screen.queryByText("Private workspace")).toBeNull();
  expect(signOut).toHaveBeenCalledTimes(1);
});

it("does not let another tab renew activity at the expired boundary", () => {
  signOut.mockReturnValueOnce(new Promise(() => {}));
  vi.setSystemTime(Date.now() + SESSION_INACTIVITY_LIMIT_MS);
  fireEvent(window, new StorageEvent("storage", {
    key: SESSION_ACTIVITY_STORAGE_KEY, newValue: String(Date.now()),
  }));
  expect(screen.queryByText("Private workspace")).toBeNull();
  expect(signOut).toHaveBeenCalledTimes(1);
});

it("honors a delayed cross-tab event recorded before expiry", () => {
  const timely = Date.now() + SESSION_INACTIVITY_LIMIT_MS - 1000;
  vi.setSystemTime(timely + 2000);
  fireEvent(window, new StorageEvent("storage", {
    key: SESSION_ACTIVITY_STORAGE_KEY, newValue: String(timely),
  }));
  fireEvent.focus(window);
  expect(screen.getByText("Private workspace")).toBeTruthy();
  expect(signOut).not.toHaveBeenCalled();
});
