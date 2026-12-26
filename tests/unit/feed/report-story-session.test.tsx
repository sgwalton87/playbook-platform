import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReportStoryControl } from "@/components/feed/ReportStoryControl";
import PublicStoryPage from "@/app/story/[id]/page";

const fake = vi.hoisted(() => ({
  user: vi.fn(), push: vi.fn(), post: vi.fn(), read: vi.fn(),
  id: "00000000-0000-4000-8000-000000000001",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fake.push }), usePathname: () => "/story/" + fake.id,
  useParams: () => ({ id: fake.id }),
}));
vi.mock("@/lib/supabaseClient", () => ({ supabase: {
  auth: { getUser: fake.user, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: fake.read }),
  rpc: async (name: string) => ({ data: name === "is_public_feed_story" ? true : [] }),
} }));

const session = (id: string) => ({ data: { user: { id } }, error: null });
const success = () => Response.json({ ok: true, report: { id: crypto.randomUUID(), targetId: fake.id } });
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fake.post);
  fake.user.mockResolvedValue(session("first"));
  fake.post.mockImplementation(async () => success());
  fake.read.mockResolvedValue({ data: { id: fake.id, user_id: "author", body: "Synthetic story",
    created_at: "2026-12-23", visibility: "public", moderation_state: "visible" } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

const control = (viewer = "first", id = fake.id) => <ReportStoryControl postId={id} viewerId={viewer} />;
const click = async (name: string) => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
};
async function draft() {
  await click("Report story");
  fireEvent.change(screen.getByLabelText(/Additional detail/), { target: { value: "Synthetic concern" } });
}
async function expire() { await act(async () => { await vi.advanceTimersByTimeAsync(16000); }); }

it("binds a public story draft to the account that opened it, including silent switches", async () => {
  await act(async () => { render(<PublicStoryPage />); });
  await draft();
  fake.user.mockResolvedValue(session("second"));
  await click("Submit report");
  expect(fake.post).not.toHaveBeenCalled();
  expect(screen.queryByDisplayValue("Synthetic concern")).toBeNull();
  expect(screen.getByRole("alert").textContent).toMatch(/account changed/i);
});

it("requires sign-in before collecting private detail on a public story", async () => {
  fake.user.mockResolvedValue({ data: { user: null } });
  render(<ReportStoryControl postId={fake.id} />);
  await click("Report story");
  expect(fake.push).toHaveBeenCalledWith("/login?next=/story/" + fake.id);
  expect(screen.queryByLabelText(/Additional detail/)).toBeNull();
});

it("cannot send after leaving the page during a pending identity check", async () => {
  const check = pending<ReturnType<typeof session>>();
  const view = render(control());
  await draft();
  fake.user.mockReturnValueOnce(check.promise);
  await click("Submit report");
  view.unmount();
  await act(async () => { check.resolve(session("first")); });
  expect(fake.post).not.toHaveBeenCalled();
});

it.each([["second", fake.id], ["first", "other-story"]])("discards drafts when the context becomes %s on %s", async (viewer, id) => {
  const view = render(control());
  await draft();
  view.rerender(control(viewer, id));
  expect(screen.queryByDisplayValue("Synthetic concern")).toBeNull();
  expect(screen.getByText("Report story")).toBeTruthy();
});

it("recovers from stalled identity checks without sending on late resolution", async () => {
  const check = pending<ReturnType<typeof session>>();
  render(control());
  await draft();
  fake.user.mockReturnValueOnce(check.promise);
  await click("Submit report");
  await expire();
  expect(screen.getByRole("alert").textContent).toMatch(/not sent/i);
  expect(screen.getByDisplayValue("Synthetic concern")).toBeTruthy();
  await act(async () => { check.resolve(session("first")); });
  expect(fake.post).not.toHaveBeenCalled();
  await click("Submit report");
  expect(fake.post).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status").textContent).toMatch(/Report submitted/);
});

it("ignores late receipt bodies and does not replay an uncertain write", async () => {
  const body = pending<unknown>();
  fake.post.mockResolvedValue({ status: 200, ok: true, json: () => body.promise });
  render(control());
  await draft();
  await click("Submit report");
  await expire();
  expect(screen.getByRole("alert").textContent).toMatch(/couldn’t confirm/);
  expect(fake.post.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => { body.resolve(await success().json()); });
  expect(screen.queryByRole("status")).toBeNull();
  expect(fake.post).toHaveBeenCalledTimes(1);
  expect(screen.getByDisplayValue("Synthetic concern")).toBeTruthy();
  await click("Cancel");
});

it("aborts an outstanding request on unmount", async () => {
  const response = pending<Response>();
  fake.post.mockReturnValue(response.promise);
  const view = render(control());
  await draft();
  await click("Submit report");
  view.unmount();
  expect(fake.post.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => { response.resolve(success()); });
});

it("does not trust a malformed report id even on the expected target", async () => {
  fake.post.mockResolvedValue(Response.json({ ok: true, report: { id: "unknown", targetId: fake.id } }));
  render(control());
  await draft();
  await click("Submit report");
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByRole("alert").textContent).toMatch(/couldn’t confirm/);
});
