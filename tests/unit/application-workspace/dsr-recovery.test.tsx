import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SealPanel from "@/components/playbook-record/SealPanel";

const entry = { id: "a1", title: "Reading club", organization: "Example School", kind: "activity" };
const ready = { entry, id: "assignment", signer: "Test Coach", status: "ready" };
const list = (item = ready) => Response.json({ items: [item], unassigned: [] });
const api = vi.fn();
const actions = () => api.mock.calls.map(([, init]) => JSON.parse(init.body).action);
afterEach(() => {
  cleanup();
  api.mockReset();
  vi.unstubAllGlobals();
});

function open() {
  vi.stubGlobal("fetch", api);
  render(<SealPanel owner="fictional" />);
  fireEvent.click(screen.getByText("Request a Playbook seal"));
}
async function invite() {
  open();
  const button = await screen.findByText("Request signature");
  fireEvent.change(screen.getByLabelText("Supervisor email"), {
    target: { value: "coach@example.invalid" },
  });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
}

it("preserves the invite receipt across a failed read and retries only the list", async () => {
  api.mockResolvedValueOnce(list())
    .mockResolvedValueOnce(Response.json({ sent: true }))
    .mockRejectedValueOnce(new Error("internal"))
    .mockResolvedValueOnce(list({ ...ready, status: "pending" }));
  await invite();
  expect(await screen.findByText(/Request sent. Status could not be refreshed/)).toBeTruthy();
  expect(screen.queryByText("Request signature")).toBeNull();
  fireEvent.click(screen.getByText("Check signatures"));
  expect(await screen.findByText("Waiting for signature")).toBeTruthy();
  expect(actions()).toEqual(["list", "invite", "list", "list"]);
  expect(screen.queryByText("Seal and open my DSR")).toBeNull();
});

it("does not imply delivery on an ambiguous response or render raw errors", async () => {
  api.mockResolvedValueOnce(list())
    .mockResolvedValueOnce(Response.json({ sent: false }))
    .mockResolvedValueOnce(Response.json({ error: "private details" }, { status: 500 }));
  await invite();
  expect(await screen.findByText(/couldn’t confirm/)).toBeTruthy();
  fireEvent.click(screen.getByText("Check signatures"));
  expect(await screen.findByText(/Status unavailable/)).toBeTruthy();
  expect(screen.queryByText(/private details|Request sent/)).toBeNull();
  expect(actions()).toEqual(["list", "invite", "list"]);
});

it("ignores reopening during submission and discards a malformed verified row", async () => {
  let finish!: (value: Response) => void;
  api.mockResolvedValueOnce(list())
    .mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(list({ ...ready, status: "verified" }));
  await invite();
  await waitFor(() => expect(actions()).toEqual(["list", "invite"]));
  const panel = screen.getByText("Request a Playbook seal").parentElement!;
  fireEvent(panel, new Event("toggle"));
  expect(actions()).toEqual(["list", "invite"]);
  finish(Response.json({ sent: true }));
  expect(await screen.findByText(/Request sent. Status could not be refreshed/)).toBeTruthy();
  expect(screen.queryByText("Seal and open my DSR")).toBeNull();
  expect(actions()).toEqual(["list", "invite", "list"]);
});

it("keeps a confirmed match distinct from a sent invitation", async () => {
  api.mockResolvedValueOnce(Response.json({ items: [], unassigned: [entry] }))
    .mockResolvedValueOnce(Response.json({ matched: true }))
    .mockResolvedValueOnce(Response.json({ items: null, unassigned: [] }));
  open();
  const button = await screen.findByText("Check supervisor");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "0" } });
  for (const [label, value] of [
    ["Supervisor name", ready.signer], ["Organization", entry.organization],
    ["School email", "coach@example.invalid"],
  ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(button);
  expect(await screen.findByText(/Match found. Status could not be refreshed/)).toBeTruthy();
  expect(actions()).toEqual(["list", "match", "list"]);
});

it("includes only a verified digest and removes the seal form on a failed refresh", async () => {
  const digest = "a".repeat(64);
  api.mockResolvedValueOnce(Response.json({
    items: [{ ...ready, status: "verified", digest }, { ...ready, id: "old", status: "confirmed" }],
    unassigned: [],
  })).mockRejectedValueOnce(new Error("offline"));
  open();
  const button = await screen.findByText("Seal and open my DSR");
  expect(new FormData(button.closest("form")!).getAll("include")).toEqual([digest]);
  expect(screen.getByText(/Signature on file/)).toBeTruthy();
  fireEvent.click(screen.getByText("Check signatures"));
  expect(await screen.findByText(/Status unavailable/)).toBeTruthy();
  expect(screen.queryByText("Seal and open my DSR")).toBeNull();
});

const signed = () => Response.json({
  items: [{ ...ready, status: "verified", digest: "f".repeat(64) }], unassigned: [],
});

it("removes a previously verified entry immediately during a status check", async () => {
  let finish!: (response: Response) => void;
  api.mockResolvedValueOnce(signed()).mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  open();
  await screen.findByText("Seal and open my DSR");
  fireEvent.click(screen.getByText("Check signatures"));
  expect(screen.queryByText("Seal and open my DSR")).toBeNull();
  expect(document.querySelector('input[name="include"]')).toBeNull();
  finish(list());
  expect(await screen.findByText("Needs verification")).toBeTruthy();
});

it("clears consent and signature forms on page exit and requires a fresh status check", async () => {
  api.mockResolvedValueOnce(list()).mockResolvedValueOnce(list());
  open();
  await screen.findByText("Request signature");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent(window, new Event("pagehide"));
  expect(screen.queryByText("Reading club")).toBeNull();
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  fireEvent.click(screen.getByText("Check signatures"));
  await screen.findByText("Request signature");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  expect(actions()).toEqual(["list", "list"]);
});

it("ignores late verified results after the scholar has left", async () => {
  let finish!: (response: Response) => void;
  api.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  open();
  await waitFor(() => expect(actions()).toEqual(["list"]));
  fireEvent(window, new Event("pagehide"));
  await act(async () => finish(signed()));
  expect(screen.queryByText("Seal and open my DSR")).toBeNull();
  expect(screen.queryByText("Reading club")).toBeNull();
});

it("does not continue or resend an interrupted invite and offers a status check", async () => {
  let finish!: (response: Response) => void;
  api.mockResolvedValueOnce(list())
    .mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(list({ ...ready, status: "pending" }));
  await invite();
  fireEvent(window, new Event("pagehide"));
  await act(async () => finish(Response.json({ sent: true })));
  expect(actions()).toEqual(["list", "invite"]);
  expect(screen.getByText(/Check signatures to reload/)).toBeTruthy();
  fireEvent.click(screen.getByText("Check signatures"));
  expect(await screen.findByText("Waiting for signature")).toBeTruthy();
  expect(actions()).toEqual(["list", "invite", "list"]);
});

it("requires a selected entry instead of silently matching the first option", async () => {
  api.mockResolvedValueOnce(Response.json({ items: [], unassigned: [entry] }));
  open();
  const button = await screen.findByText("Check supervisor");
  for (const [label, value] of [
    ["Supervisor name", ready.signer], ["Organization", entry.organization],
    ["School email", "coach@example.invalid"],
  ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.submit(button.closest("form")!);
  expect(actions()).toEqual(["list"]);
  expect(screen.getByRole("status").textContent).toMatch(/Choose an entry/);
});

it("keeps the entry editable without contacting the service before consent", async () => {
  api.mockResolvedValueOnce(list());
  open();
  const button = await screen.findByText("Request signature");
  fireEvent.change(screen.getByLabelText("Supervisor email"), { target: { value: "coach@example.invalid" } });
  fireEvent.submit(button.closest("form")!);
  expect(actions()).toEqual(["list"]);
  expect(screen.getByRole("status").textContent).toMatch(/confirm sharing/);
  expect(screen.getByLabelText("Supervisor email")).toHaveProperty("value", "coach@example.invalid");
});

it("distinguishes revoked access from a temporary failure and drops prior digests", async () => {
  api.mockResolvedValueOnce(signed()).mockResolvedValueOnce(new Response("private detail", { status: 403 }));
  open();
  await screen.findByText("Seal and open my DSR");
  fireEvent.click(screen.getByText("Check signatures"));
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/active learner account/));
  expect(screen.queryByText(/private detail|Reading club|Seal and open/)).toBeNull();
  expect(document.querySelector('input[name="include"]')).toBeNull();
  expect(actions()).toEqual(["list", "list"]);
});

it("preserves sent confirmation on access loss without suggesting a resend", async () => {
  api.mockResolvedValueOnce(list()).mockResolvedValueOnce(Response.json({ sent: true }))
    .mockResolvedValueOnce(new Response("private detail", { status: 403 }));
  await invite();
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Request sent.*active learner account/));
  expect(screen.queryByText(/private detail|Request signature/)).toBeNull();
  expect(actions()).toEqual(["list", "invite", "list"]);
});

it("withholds the seal action on a repeated verified digest", async () => {
  const item = { ...ready, status: "verified", digest: "a".repeat(64) };
  api.mockResolvedValueOnce(Response.json({ items: [item, { ...item, id: "second" }], unassigned: [] }));
  open();
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Status unavailable/));
  expect(screen.queryByText("Seal and open my DSR")).toBeNull();
});
