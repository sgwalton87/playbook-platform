import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Reset from "@/app/reset-password/page";
import { SESSION_INACTIVITY_LIMIT_MS as limit } from "@/lib/auth/sessionTimeout";

const auth = vi.hoisted(() => ({
  verifyOtp: vi.fn(), getSession: vi.fn(), signOut: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
}));
vi.mock("@/lib/supabaseClient", () => ({ supabase: { auth } }));
vi.mock("@/lib/auth/screenNewPassword", () => ({ screenNewPassword: async () => null }));
vi.mock("@/components/brand/PlaybookLogo", () => ({ default: () => null }));
vi.mock("@hcaptcha/react-hcaptcha", () => ({ default: () => null }));

const session = { user: { id: "recovery-fixture" } };
beforeEach(async () => {
  vi.useFakeTimers();
  auth.verifyOtp.mockResolvedValue({data:{session}, error:null});
  auth.getSession.mockResolvedValue({data:{session}, error:null});
  auth.getUser.mockResolvedValue({data:{user:session.user}, error:null});
  auth.signOut.mockImplementation(async () => {
    auth.getSession.mockResolvedValue({data:{session:null}, error:null});
    return {error:null};
  });
  auth.updateUser.mockResolvedValue({error:null});
  window.history.replaceState(null,"","/reset-password?token_hash=fixture&type=recovery");
  await act(async () => { render(<Reset/>); });
  for (const label of ["New password","Confirm new password"]) {
    fireEvent.change(screen.getByLabelText(label), {target:{value:"fixture-only"}});
  }
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
  window.history.replaceState(null,"","/");
});
const submit = () => fireEvent.click(screen.getByRole("button",{name:"Update password"}));
const expire = () => act(async () => { await vi.advanceTimersByTimeAsync(limit); });

it("clears a verified recovery form at five minutes and closes only its local session", async () => {
  await expire();
  expect(screen.queryByLabelText("New password")).toBeNull();
  expect(screen.queryByLabelText("Confirm new password")).toBeNull();
  expect(screen.getByText(/recovery session expired/i)).toBeTruthy();
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({scope:"local"});
  expect(auth.updateUser).not.toHaveBeenCalled();
});

it("rejects a late submit even when timers were suspended", async () => {
  vi.setSystemTime(Date.now()+limit);
  await act(async () => { submit(); });
  expect(auth.updateUser).not.toHaveBeenCalled();
  expect(auth.getUser).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("New password")).toBeNull();
});

it("rechecks the deadline after identity verification", async () => {
  auth.getUser.mockImplementationOnce(async () => {
    vi.setSystemTime(Date.now()+limit);
    return {data:{user:session.user},error:null};
  });
  await act(async () => { submit(); });
  expect(auth.updateUser).not.toHaveBeenCalled();
  expect(auth.signOut).toHaveBeenCalledTimes(1);
});

it("keeps a different signed-in account intact on timeout", async () => {
  auth.getSession.mockResolvedValueOnce({data:{session:{user:{id:"other"}}},error:null});
  await expire();
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(screen.getByText(/different account/i)).toBeTruthy();
  expect(screen.queryByText(/your password changed/i)).toBeNull();
});

it("offers only cleanup retry on expired session sign-out failure", async () => {
  auth.signOut.mockRejectedValueOnce(new Error("sensitive provider details"));
  await expire();
  expect(document.body.textContent).not.toContain("sensitive provider details");
  expect(screen.queryByText(/your password changed/i)).toBeNull();
  await act(async () => { fireEvent.click(screen.getByText("Retry sign-out")); });
  expect(auth.updateUser).not.toHaveBeenCalled();
  expect(auth.signOut).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/recovery session expired/i)).toBeTruthy();
});

it("does not submit after the form unmounts during verification", async () => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  auth.getUser.mockImplementationOnce(async () => {
    await held;
    return {data:{user:session.user},error:null};
  });
  await act(async () => { submit(); });
  expect(auth.getUser).toHaveBeenCalledTimes(1);
  cleanup();
  await act(async () => { release(); });
  expect(auth.updateUser).not.toHaveBeenCalled();
});

it.each([true,false])("does not race expiry against a submitted write (success %s)", async success => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  auth.updateUser.mockImplementationOnce(async () => {
    await held;
    return {error: success ? null : new Error("write rejected")};
  });
  await act(async () => { submit(); });
  await expire();
  const input = screen.getByLabelText("New password") as HTMLInputElement;
  expect(input.value).toBe("");
  expect(input.disabled).toBe(true);
  expect(auth.signOut).not.toHaveBeenCalled();
  await act(async () => { release(); });
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(screen.getByText(success ? /your account is secure/i : /recovery session expired/i)).toBeTruthy();
});

it("clears both drafts across history navigation without resetting the verified window", async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(limit-1000); });
  fireEvent(window,new Event("pagehide"));
  fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}));
  for (const label of ["New password","Confirm new password"]) {
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe("");
  }
  expect(auth.verifyOtp).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(screen.getByText(/recovery session expired/i)).toBeTruthy();
});

it("cancels a pending pre-write identity check on pagehide and permits deliberate re-entry", async () => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  auth.getUser.mockImplementationOnce(async () => {
    await held;
    return {data:{user:session.user},error:null};
  });
  await act(async () => { submit(); });
  expect(auth.getUser).toHaveBeenCalledTimes(1);
  fireEvent(window,new Event("pagehide"));
  await act(async () => { release(); });
  expect(auth.updateUser).not.toHaveBeenCalled();
  fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}));
  for (const label of ["New password","Confirm new password"]) {
    fireEvent.change(screen.getByLabelText(label), {target:{value:"reentered-fixture"}});
  }
  await act(async () => { submit(); });
  expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({password:"reentered-fixture"});
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({scope:"local"});
});

it("does not extend the verified window when the device clock moves back", async () => {
  vi.setSystemTime(Date.now() - limit);
  await expire();
  expect(screen.getByText(/recovery session expired/i)).toBeTruthy();
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({scope:"local"});
});

it.each([limit - 1000, limit])("counts %i ms spent verifying the link", async delay => {
  cleanup();
  window.history.replaceState(null, "", "/reset-password?token_hash=delayed&type=recovery");
  auth.verifyOtp.mockImplementationOnce(async () => {
    vi.setSystemTime(Date.now() + delay);
    return {data:{session}, error:null};
  });
  await act(async () => { render(<Reset/>); });
  if (delay < limit) {
    expect(screen.getByLabelText("New password")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(limit - delay); });
  }
  expect(screen.queryByLabelText("New password")).toBeNull();
  expect(screen.getByText(/recovery session expired/i)).toBeTruthy();
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({scope:"local"});
  expect(auth.updateUser).not.toHaveBeenCalled();
});

it("does not reopen the reset form while expired local state remains", async () => {
  auth.signOut.mockResolvedValueOnce({error:null});
  await expire();
  expect(screen.getByText("Retry sign-out")).toBeTruthy();
  expect(screen.queryByLabelText("New password")).toBeNull();
  expect(auth.updateUser).not.toHaveBeenCalled();
  expect(auth.signOut).toHaveBeenCalledTimes(1);
});
