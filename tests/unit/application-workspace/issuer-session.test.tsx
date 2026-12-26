import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Page from "@/app/record/issuer/page";

type Listener = (event: string, session: { user: { id: string } } | null) => void;
const auth = vi.hoisted(() => ({ notify: vi.fn<Listener>(), unsubscribe: vi.fn() }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { auth: { onAuthStateChange(listener: Listener) {
    auth.notify.mockImplementation(listener);
    listener("INITIAL_SESSION", { user: { id: "one" } });
    return { data: { subscription: { unsubscribe: auth.unsubscribe } } };
  } } },
}));
const fetcher = vi.fn();
const item = { id: crypto.randomUUID(), title: "Private exhibit", achievement: "Music",
  issued: false, expiresAt: "2099-01-01T00:00:00Z" };
const queue = (owner = "one") => Response.json({ owner, items: [item] });
function open() {
  vi.stubGlobal("fetch", fetcher);
  return render(<Page />);
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("clears the queue and confirmation on sign-out without waiting for focus", async () => {
  fetcher.mockResolvedValueOnce(queue());
  const view = open();
  fireEvent.click(await screen.findByText("Review evidence"));
  act(() => auth.notify("SIGNED_OUT", null));
  expect(screen.queryByText("Private exhibit")).toBeNull();
  expect(screen.queryByText("Confirm verification")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(auth.unsubscribe).toHaveBeenCalledOnce();
});

it("keeps a confirmation on token rotation for the same account", async () => {
  fetcher.mockResolvedValueOnce(queue());
  open();
  fireEvent.click(await screen.findByText("Review evidence"));
  act(() => auth.notify("TOKEN_REFRESHED", { user: { id: "one" } }));
  expect(screen.getByText("Confirm verification")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("rejects a successful queue belonging to another account", async () => {
  fetcher.mockResolvedValueOnce(queue("other"));
  await act(async () => { open(); });
  expect(screen.queryByText("Private exhibit")).toBeNull();
  expect(screen.getByRole("status").textContent).toMatch(/sign-in/);
});

it("does not restore a previous issuer after an in-flight switch", async () => {
  let release!: (value: Response) => void;
  fetcher.mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }))
    .mockResolvedValueOnce(Response.json({ owner: "two", items: [] }));
  open();
  act(() => auth.notify("SIGNED_IN", { user: { id: "two" } }));
  await act(async () => release(queue()));
  expect(screen.queryByText("Private exhibit")).toBeNull();
  expect(screen.getByText("No current assignments.")).toBeTruthy();
});

it("removes private details on page exit and reloads only on return", async () => {
  fetcher.mockResolvedValueOnce(queue()).mockResolvedValueOnce(Response.json({ owner: "one", items: [] }));
  open();
  await screen.findByText("Private exhibit");
  fireEvent(window, new Event("pagehide"));
  expect(screen.queryByText("Private exhibit")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("No current assignments.");
});

it("performs no read in a hidden tab", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  fetcher.mockResolvedValueOnce(queue());
  await act(async () => { open(); });
  expect(fetcher).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("Private exhibit");
});

it("never interprets a string as a verified decision", async () => {
  fetcher.mockResolvedValueOnce(Response.json({ owner: "one", items: [{ ...item, issued: "false" }] }));
  await act(async () => { open(); });
  expect(screen.queryByText("Withdraw verification")).toBeNull();
  expect(screen.getByRole("status").textContent).toMatch(/sign-in/);
});

it("keeps a late decision receipt out of a different issuer's queue", async () => {
  let release!: (value: Response) => void;
  fetcher.mockResolvedValueOnce(queue())
    .mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }))
    .mockResolvedValueOnce(Response.json({ owner: "two", items: [] }));
  open();
  fireEvent.click(await screen.findByText("Review evidence"));
  fireEvent.click(screen.getByText("Confirm verification"));
  act(() => auth.notify("SIGNED_IN", { user: { id: "two" } }));
  await screen.findByText("No current assignments.");
  await act(async () => release(Response.json({ recorded: true })));
  expect(screen.queryByText("Verification recorded.")).toBeNull();
  expect(screen.queryByText("Private exhibit")).toBeNull();
  expect(fetcher.mock.calls.map(([, options]) => options.method ?? "GET")).toEqual(["GET", "POST", "GET"]);
});
