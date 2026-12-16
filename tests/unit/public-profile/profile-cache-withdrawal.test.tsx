import ScholarRecordDashboard from "@/components/scholar/ScholarRecordDashboard";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import PublicProfilePage from "@/app/u/[username]/page";

const { lookup, subscribe, nested } = vi.hoisted(() => ({ lookup: vi.fn(), subscribe: vi.fn(), nested: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams: () => ({ username: "maple" }), useRouter: () => ({}) }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: "peer" } } }),
      onAuthStateChange: subscribe,
    },
    rpc: () => ({ maybeSingle: lookup }),
    from: nested,
  },
}));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("discards pending responses across history restore, focus and account changes", async () => {
  const unsubscribe = vi.fn();
  subscribe.mockReturnValue({ data: { subscription: { unsubscribe } } });
  const pending = Promise.withResolvers<{ data: {id: string} }>();
  lookup.mockReturnValueOnce(pending.promise).mockResolvedValue({ data: null });
  const view = render(<PublicProfilePage />);
  await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  expect(view.container.childElementCount).toBe(0);
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("Profile not found");
  expect(lookup).toHaveBeenCalledTimes(2);
  await act(async () => pending.resolve({ data: {id: "old"} }));
  expect(nested).not.toHaveBeenCalled();
  fireEvent.focus(window);
  await screen.findByText("Profile not found");
  const auth = subscribe.mock.calls[0][0];
  act(() => auth("INITIAL_SESSION", { user: { id: "peer" } }));
  act(() => auth("SIGNED_IN", { user: { id: "other" } }));
  await screen.findByText("Profile not found");
  expect(lookup).toHaveBeenCalledTimes(4);
  view.unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it("renders authorized scores without exposing nested evidence or crashing on missing scores", () => {
  const { rerender } = render(<ScholarRecordDashboard record={{academics: {
    sat: {total: 1420, evidence: ["private"]}, act: {composite: 32, evidence: ["private"]},
  }}} />);
  expect(screen.getByText("1420")).toBeTruthy();
  expect(screen.getByText("32")).toBeTruthy();
  expect(screen.queryByText("private")).toBeNull();
  rerender(<ScholarRecordDashboard record={{academics: {
    sat: {total: null, evidence: []}, act: {composite: null, evidence: []},
  }}} />);
  expect(screen.queryByText("1420")).toBeNull();
  expect(screen.queryByText("32")).toBeNull();
});
