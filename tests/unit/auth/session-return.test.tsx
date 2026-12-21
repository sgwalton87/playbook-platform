import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SessionGuard from "@/components/auth/SessionGuard";
import { SESSION_ACTIVITY_STORAGE_KEY as key, SESSION_INACTIVITY_LIMIT_MS as limit } from "@/lib/auth/sessionTimeout";

const fixture = vi.hoisted(() => ({
  path: "/admin",
  signOut: vi.fn(),
  privateRead: vi.fn(),
}));
vi.mock("next/navigation", () => ({ usePathname: () => fixture.path }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { auth: {
    signOut: fixture.signOut,
    getUser: async () => ({ data: { user: { id: "fixture" } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
  } },
}));

function Workspace() {
  fixture.privateRead();
  return <p>Private records</p>;
}

beforeEach(() => {
  vi.useFakeTimers();
  fixture.path = "/admin";
  fixture.signOut.mockReturnValue(new Promise(() => {}));
  localStorage.setItem(key, String(Date.now() - limit));
});
afterEach(() => {
  cleanup();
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
