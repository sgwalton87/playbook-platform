import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SessionGuard from "@/components/auth/SessionGuard";
import ActiveScholarContextSelector from "@/components/shell/ActiveScholarContextSelector";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    channel: () => {
      const channel = {
        on: (kind: string, _filter: unknown, listener: (value: unknown) => void) => {
          if (kind === "system") queueMicrotask(() => listener({ extension: "postgres_changes", status: "ok" }));
          return channel;
        },
        subscribe: (status: (value: string) => void) => {
          queueMicrotask(() => status("SUBSCRIBED"));
          return channel;
        },
      };
      return channel;
    },
    removeChannel: vi.fn(),
    auth: {
      getUser,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  getUser.mockReset();
  localStorage.clear();
});

it("drops a revoked Scholar when the same supporter returns through browser history", async () => {
  const supporter = { data: { user: { id: "supporter" } } };
  const verification = Promise.withResolvers<typeof supporter>();
  getUser.mockResolvedValueOnce(supporter).mockReturnValueOnce(verification.promise);

  const revoked = { relationship_id: "first", display_name: "Scholar One", relationship: "mentor" };
  const retained = { relationship_id: "second", display_name: "Scholar Two", relationship: "mentor" };
  const refreshed = Promise.withResolvers<Response>();
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ available: [revoked, retained], active: revoked }))
    .mockReturnValueOnce(refreshed.promise);
  vi.stubGlobal("fetch", request);

  render(<SessionGuard><ActiveScholarContextSelector /></SessionGuard>);
  const selector = { name: "Choose active Scholar" };
  expect(await screen.findByRole("combobox", selector)).toHaveProperty("value", "first");
  expect(screen.getByText("Scholar One")).toBeTruthy();

  // The relationship ended while the page was in the browser's back/forward cache.
  await act(async () => {
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  });
  expect(getUser).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/Scholar One/)).toBeNull();
  expect(screen.queryByRole("combobox", selector)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);

  await act(async () => verification.resolve(supporter));
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith("/api/support-context", { cache: "no-store" });
  expect(screen.queryByText(/Scholar One/)).toBeNull();
  expect(screen.queryByRole("combobox", selector)).toBeNull();

  await act(async () => refreshed.resolve(Response.json({ available: [retained], active: null })));
  expect(await screen.findByRole("combobox", selector)).toHaveProperty("value", "");
  expect(screen.queryByText(/Scholar One/)).toBeNull();
  expect(screen.getByRole("option", { name: /Scholar Two/ })).toHaveProperty("value", "second");
  expect(request).toHaveBeenCalledTimes(2);
});
