import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Verify from "@/app/record/verify/page";

const auth = vi.hoisted(() => ({
  change: vi.fn(),
  unsubscribe: vi.fn(),
}));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { auth: { onAuthStateChange: (change: typeof auth.change) => {
    auth.change = change;
    change("INITIAL_SESSION", { user: { id: "original" } });
    return { data: { subscription: { unsubscribe: auth.unsubscribe } } };
  } } },
}));

const link = "#invite=" + "x".repeat(43);
const api = vi.fn();
const review = {
  entry: { name: "Test Learner", title: "Reading club", organization: "Example School", hours: 8 },
  signer: "Test Coach",
  digest: "b".repeat(64),
};

function start(hash = link) {
  history.replaceState(null, "", "/record/verify" + hash);
  vi.stubGlobal("fetch", api);
  render(<Verify />);
  fireEvent.click(screen.getByText("Review entry"));
}

async function prepare() {
  start();
  await screen.findByText("Reading club");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "confirmed" } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: review.signer } });
  fireEvent.click(screen.getByRole("checkbox"));
  return screen.getByText("Submit signed decision");
}

afterEach(() => {
  cleanup();
  api.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

it("requires exactly one invitation before contacting the service", () => {
  start(link + "&invite=" + "y".repeat(43));
  expect(api).not.toHaveBeenCalled();
  expect(screen.getByText(/Open the invitation from/)).toBeTruthy();
});

it("rejects a malformed entry without exposing API data", async () => {
  api.mockResolvedValueOnce(Response.json({ ...review, entry: { title: { invalid: true } } }));
  start();
  expect(await screen.findByText(/Review unavailable/)).toBeTruthy();
  expect(screen.queryByText("Submit signed decision")).toBeNull();
});

it("requires explicit acknowledgment and never automatically resends", async () => {
  api.mockResolvedValueOnce(Response.json(review)).mockResolvedValueOnce(Response.json({ recorded: false }));
  fireEvent.click(await prepare());
  expect(await screen.findByText(/couldn’t confirm/)).toBeTruthy();
  expect(screen.queryByText(/has been recorded/)).toBeNull();
  expect(screen.queryByText("Submit signed decision")).toBeNull();
  expect(api).toHaveBeenCalledTimes(2);
});

it("prevents signing a different invitation with the old form", async () => {
  api.mockResolvedValueOnce(Response.json(review));
  const button = await prepare();
  history.replaceState(null, "", "#invite=" + "y".repeat(43));
  fireEvent.click(button);
  expect(api).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Reading club")).toBeNull();
});

it("requires consent before sending and ignores repeated submission while waiting", async () => {
  let finish!: (response: Response) => void;
  api.mockResolvedValueOnce(Response.json(review))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
  const form = (await prepare()).closest("form")!;
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.submit(form);
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(api).toHaveBeenCalledTimes(2);
  expect(JSON.parse(api.mock.calls[1][1].body)).toMatchObject({
    action: "decide", digest: review.digest, confirm: true, decision: "confirmed",
  });
  finish(Response.json({ recorded: true }));
  expect(await screen.findByText(/has been recorded/)).toBeTruthy();
  expect(location.hash).toBe("");
});

it("retains the acknowledgment if browser history cleanup fails", async () => {
  api.mockResolvedValueOnce(Response.json(review)).mockResolvedValueOnce(Response.json({ recorded: true }));
  const button = await prepare();
  vi.spyOn(history, "replaceState").mockImplementationOnce(() => { throw new Error("blocked"); });
  fireEvent.click(button);
  expect(await screen.findByText(/has been recorded/)).toBeTruthy();
  expect(screen.queryByText("Submit signed decision")).toBeNull();
});

it("keeps raw errors off the review screen", async () => {
  api.mockResolvedValueOnce(Response.json({ error: "internal details" }, { status: 500 }));
  start();
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Review unavailable"));
  expect(screen.queryByText(/internal details/)).toBeNull();
});

it.each(["SIGNED_OUT", "SIGNED_IN", "USER_UPDATED"])("clears the review and signature on %s", async (event) => {
  api.mockResolvedValueOnce(Response.json(review));
  await prepare();
  act(() => auth.change(event, event === "SIGNED_OUT" ? null : { user: { id: "other" } }));
  expect(screen.queryByText("Test Learner")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
});

it("keeps a same-account token refresh and removes the listener on exit", async () => {
  api.mockResolvedValueOnce(Response.json(review));
  await prepare();
  act(() => auth.change("TOKEN_REFRESHED", { user: { id: "original" } }));
  expect(screen.getByText("Reading club")).toBeTruthy();
  auth.unsubscribe.mockClear();
  cleanup();
  expect(auth.unsubscribe).toHaveBeenCalledTimes(1);
});

it("does not revive a hidden review from history or reuse the signature", async () => {
  api.mockResolvedValueOnce(Response.json(review)).mockResolvedValueOnce(Response.json(review));
  await prepare();
  fireEvent(window, new Event("pagehide"));
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  expect(screen.queryByText("Reading club")).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Review entry"));
  await screen.findByText("Reading club");
  expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
});

it("drops the first response even when the same invitation is reopened", async () => {
  let finish!: (response: Response) => void;
  api.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(Response.json({ ...review, entry: { ...review.entry, title: "Current activity" } }));
  start();
  fireEvent(window, new Event("pagehide"));
  fireEvent.click(screen.getByText("Review entry"));
  await screen.findByText("Current activity");
  await act(async () => finish(Response.json(review)));
  expect(screen.queryByText("Reading club")).toBeNull();
  expect(screen.getByText("Current activity")).toBeTruthy();
});

it("does not show a former signer's acknowledgment or resend after switching accounts", async () => {
  let finish!: (response: Response) => void;
  api.mockResolvedValueOnce(Response.json(review))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
  fireEvent.click(await prepare());
  act(() => auth.change("SIGNED_OUT", null));
  await act(async () => finish(Response.json({ recorded: true })));
  expect(screen.queryByText(/has been recorded/)).toBeNull();
  expect(screen.getByText(/before signing again/)).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(2);
});
