import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Reset from "@/app/reset-password/page";

const auth = vi.hoisted(() => ({
  verifyOtp: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(),
  signOut: vi.fn(), getSession: vi.fn(),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
}));
vi.mock("@/lib/supabaseClient", () => ({ supabase: { auth } }));
vi.mock("@/lib/auth/screenNewPassword", () => ({ screenNewPassword: async () => null }));
vi.mock("@/components/brand/PlaybookLogo", () => ({ default: () => null }));
vi.mock("@hcaptcha/react-hcaptcha", () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/");
});

async function submit() {
  const user = { id: "fixture" };
  const session = { data: { session: { user } }, error: null };
  auth.verifyOtp.mockResolvedValue(session);
  auth.getUser.mockResolvedValue({ data: { user }, error: null });
  auth.getSession.mockImplementation(async () => {
    // Only a successful local sign-out clears the fixture session.
    const last = auth.signOut.mock.results.at(-1);
    if (last?.type === "return") {
      const result = await Promise.resolve(last.value).catch(() => null);
      if (result?.error === null) return { data: { session: null }, error: null };
    }
    return session;
  });
  auth.updateUser.mockResolvedValue({ error: null });
  window.history.replaceState(null, "", "/reset-password?token_hash=fixture&type=recovery");
  render(<Reset />);
  for (const label of ["New password", "Confirm new password"]) {
    fireEvent.change(await screen.findByLabelText(label), { target: { value: "fixture-only" } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Update password" }));
}

it.each(["returned", "thrown"])("retries only local sign-out after a %s failure", async mode => {
  const error = new Error("private-provider-detail");
  if (mode === "returned") auth.signOut.mockResolvedValueOnce({ error });
  else auth.signOut.mockRejectedValueOnce(error);
  auth.signOut.mockResolvedValueOnce({ error: null });
  await submit();
  const retry = await screen.findByRole("button", { name: "Retry sign-out" });
  expect(screen.getByRole("alert").textContent).toContain("Your password changed");
  expect(document.body.textContent).not.toContain(error.message);
  expect(screen.queryByLabelText("New password")).toBeNull();
  expect(screen.queryByText("Your account is secure")).toBeNull();
  fireEvent.click(retry);
  await screen.findByText("Your account is secure");
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
  expect(auth.signOut.mock.calls).toEqual([[{ scope: "local" }], [{ scope: "local" }]]);
});

it("does not sign out a different account on retry", async () => {
  auth.signOut.mockResolvedValueOnce({ error: {} });
  await submit();
  const retry = await screen.findByRole("button", { name: "Retry sign-out" });
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: "other" } } }, error: null });
  fireEvent.click(retry);
  await screen.findByText(/different account/i);
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Your account is secure")).toBeNull();
});

it("confirms completion after successful local sign-out", async () => {
  auth.signOut.mockResolvedValueOnce({ error: null });
  await submit();
  await screen.findByText("Your account is secure");
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
});

it("keeps sign-out pending on a session lookup error and handles an already closed session", async () => {
  auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: new Error("offline") });
  await submit();
  const retry = await screen.findByRole("button", { name: "Retry sign-out" });
  expect(screen.queryByText("Your account is secure")).toBeNull();
  auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
  fireEvent.click(retry);
  await screen.findByText("Your account is secure");
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
});

it("leaves password update failures separate from sign-out", async () => {
  auth.updateUser.mockResolvedValueOnce({ error: new Error("provider") });
  await submit();
  expect((await screen.findByRole("alert")).textContent).toContain("couldn't update your password");
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(auth.getSession).not.toHaveBeenCalled();
});

it.each([
  { data: {}, error: null },
  { data: { session: null }, error: new Error("fixture-offline") },
  { data: { session: { user: { id: "fixture" } } }, error: null },
])("requires confirmed local closure before showing success %#", async after => {
  auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: "fixture" } } }, error: null })
    .mockResolvedValueOnce(after);
  auth.signOut.mockResolvedValue({ error: null });
  await submit();
  const retry = await screen.findByRole("button", { name: "Retry sign-out" });
  expect(screen.queryByText("Your account is secure")).toBeNull();
  expect(document.body.textContent).not.toContain("fixture-offline");
  auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
  fireEvent.click(retry);
  await screen.findByText("Your account is secure");
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
  expect(auth.signOut).toHaveBeenCalledTimes(1);
});

it("protects an account that arrives during sign-out", async () => {
  auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: "fixture" } } }, error: null })
    .mockResolvedValueOnce({ data: { session: { user: { id: "other" } } }, error: null });
  auth.signOut.mockResolvedValue({ error: null });
  await submit();
  await screen.findByText(/different account/i);
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Your account is secure")).toBeNull();
});

it("holds cleanup when the first lookup omits a session field", async () => {
  auth.getSession.mockResolvedValueOnce({ data: {}, error: null });
  await submit();
  await screen.findByRole("button", { name: "Retry sign-out" });
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(screen.queryByText("Your account is secure")).toBeNull();
});
