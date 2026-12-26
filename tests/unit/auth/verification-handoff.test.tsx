import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CapabilityDirectory from "@/components/explore/CapabilityDirectory";
import { ACCOUNT_CAPABILITY_GROUP } from "@/lib/platform/capabilityCatalog";
import Login from "@/app/login/page";
import CheckEmailPage from "@/app/check-email/page";
import { USER_PATHWAYS } from "@/lib/auth/userPathways";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { EMAIL_VERIFICATION_RESEND_ERROR_MESSAGE } from "@/lib/auth/emailVerification";

const mock = vi.hoisted(() => ({
  params: new URLSearchParams(), push: vi.fn(), google: vi.fn(), signUp: vi.fn(), resend: vi.fn(), network: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mock.push }), useSearchParams: () => mock.params,
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/auth/screenNewPassword", () => ({ screenNewPassword: async () => null }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: { auth: { signInWithOAuth: mock.google, signUp: mock.signUp, resend: mock.resend } } }));
vi.mock("@hcaptcha/react-hcaptcha", () => ({
  default: ({ onVerify, onExpire }: { onVerify: (value: string) => void; onExpire: () => void }) =>
    <><button type="button" onClick={() => onVerify("fixture")}>Solve fixture</button>
      <button type="button" onClick={() => onExpire()}>Expire fixture</button></>,
}));

const address = "applicant+test@example.invalid";
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", mock.network);
  vi.stubEnv("NEXT_PUBLIC_HCAPTCHA_SITE_KEY", "fixture-only");
  mock.params = new URLSearchParams();
  mock.signUp.mockResolvedValue({ error: null });
  mock.resend.mockResolvedValue({ data: {}, error: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const click = async (name: string) => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
};
const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const send = "Resend verification email";
const input = () => screen.getByLabelText("Signup email");
const enter = () => fireEvent.change(input(), { target: { value: address } });
const button = () => screen.getByRole("button", { name: send });

it("keeps the address out of signup navigation and preserves the chosen pathway", async () => {
  mock.params.set("mode", "signup");
  await act(async () => { render(<Login />); });
  fireEvent.click(screen.getByText("Parent / Guardian"));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: address } });
  fireEvent.change(screen.getByPlaceholderText("Enter password"), { target: { value: "Synthetic fixture only!" } });
  await click("Solve fixture");
  await click("Create Account");
  expect(mock.signUp).toHaveBeenCalledTimes(1);
  expect(mock.push).toHaveBeenCalledWith("/check-email?role=family");
  expect(mock.network).not.toHaveBeenCalled();
});

it.each(PUBLIC_ONBOARDING_ROLES)("shows the %s pathway without assuming delivery or contacting a provider", role => {
  mock.params.set("role", role);
  render(<CheckEmailPage />);
  const pathway = USER_PATHWAYS.find(item => item.role === role)!;
  expect(screen.getByRole("heading", { name: pathway.label })).toBeTruthy();
  expect(screen.queryByText("Confirmation sent")).toBeNull();
  expect(screen.queryByText("Solve fixture")).toBeNull();
  expect(mock.resend).not.toHaveBeenCalled();
});

it.each(["", "admin", "unknown"])("does not assign a fallback role for %s or trust a query address", role => {
  mock.params.set("role", role);
  mock.params.set("email", address);
  render(<CheckEmailPage />);
  expect(screen.queryByText("Selected pathway")).toBeNull();
  expect(document.body.textContent).not.toContain("example.invalid");
  expect(mock.resend).not.toHaveBeenCalled();
});

it("recovers an invalid link with explicit input, fresh verification and the canonical callback", async () => {
  mock.params.set("status", "invalid");
  mock.params.set("email", "untrusted@example.invalid");
  render(<CheckEmailPage />);
  expect(screen.getByRole("status").textContent).toContain("expired");
  expect(input()).toHaveProperty("value", "");
  await click("Solve fixture");
  expect(button()).toHaveProperty("disabled", true);
  enter();
  await click("Expire fixture");
  expect(button()).toHaveProperty("disabled", true);
  await click("Solve fixture");
  await click(send);
  expect(mock.resend).toHaveBeenCalledExactlyOnceWith({
    type: "signup", email: address,
    options: { captchaToken: "fixture", emailRedirectTo: location.origin + "/auth/callback" },
  });
  expect(screen.getByRole("status").textContent).toContain("If");
  expect(document.body.textContent).not.toContain(address);
  await tick(61000);
  expect(button()).toHaveProperty("disabled", true);
  expect(mock.resend).toHaveBeenCalledTimes(1);
});

it.each(["reject", "provider", "timeout"])("recovers from %s without leaking details or replaying a request", async mode => {
  const error = new Error("private diagnostic");
  let finish!: () => void;
  if (mode === "timeout") mock.resend.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ error: null }); }));
  if (mode === "reject") mock.resend.mockRejectedValueOnce(error);
  if (mode === "provider") mock.resend.mockResolvedValueOnce({ error });
  render(<CheckEmailPage />);
  await click("Request a new link");
  enter();
  await click("Solve fixture");
  await click(send);
  if (mode === "timeout") {
    expect(screen.getByRole("button", { name: "Sending…" })).toHaveProperty("disabled", true);
    await tick(121000);
    await act(async () => { finish(); });
    expect(screen.getByRole("status").textContent).toMatch(/couldn’t confirm/);
  } else {
    expect(screen.getByRole("status").textContent).toBe(EMAIL_VERIFICATION_RESEND_ERROR_MESSAGE);
  }
  expect(document.body.textContent).not.toContain("private diagnostic");
  await tick(61000);
  expect(mock.resend).toHaveBeenCalledTimes(1);
  expect(button()).toHaveProperty("disabled", true);
  await click("Solve fixture");
  await click(send);
  expect(mock.resend).toHaveBeenCalledTimes(2);
  expect(mock.network).not.toHaveBeenCalled();
});

it("blocks resend without configured verification", async () => {
  vi.stubEnv("NEXT_PUBLIC_HCAPTCHA_SITE_KEY", "");
  mock.params.set("status", "invalid");
  render(<CheckEmailPage />);
  expect(screen.getByText(/security check is unavailable/i)).toBeTruthy();
  expect(button()).toHaveProperty("disabled", true);
  expect(mock.resend).not.toHaveBeenCalled();
});

it("guides returning applicants from Explore to Login and opens a blank recovery form without sending", async () => {
  const directory = render(<CapabilityDirectory groups={[ACCOUNT_CAPABILITY_GROUP]} />);
  expect(screen.getByText(/On the login page, choose Need a new verification link/i)).toBeTruthy();
  directory.unmount();
  const login = render(<Login />);
  const link = screen.getByRole("link", { name: "Need a new verification link?" });
  expect(link.getAttribute("href")).toBe("/check-email?resend=1");
  expect(screen.getByRole("link", { name: "Forgot your password?" }).getAttribute("href")).toBe("/reset-password");
  mock.params = new URL(link.getAttribute("href")!, location.origin).searchParams;
  login.unmount();
  await act(async () => { render(<CheckEmailPage />); });
  expect(input()).toHaveProperty("value", "");
  expect(button()).toHaveProperty("disabled", true);
  expect(screen.getByRole("status").textContent).not.toContain("expired");
  expect(mock.resend).not.toHaveBeenCalled();
  expect(mock.signUp).not.toHaveBeenCalled();
  expect(mock.network).not.toHaveBeenCalled();
});

it("invitation return preserves signup and resend without forwarding a locator or email",async()=>{
  const secret="c".repeat(64);
  mock.params=new URLSearchParams({mode:"signup",invite:secret});
  const first=render(<Login/>);
  fireEvent.click(screen.getByText("Parent / Guardian"));
  fireEvent.change(screen.getByLabelText("Email"),{target:{value:address}});
  fireEvent.change(screen.getByPlaceholderText("Enter password"),{target:{value:"Synthetic fixture only!"}});
  await click("Solve fixture");
  await click("Create Account");
  const target=location.origin+"/auth/callback?invite=inbox";
  expect(mock.signUp.mock.calls[0][0].options.emailRedirectTo).toBe(target);
  expect(mock.push).toHaveBeenCalledWith("/check-email?role=family&invite=inbox");
  first.unmount();
  mock.params=new URLSearchParams("role=family&invite=inbox&resend=1");
  render(<CheckEmailPage/>);
  expect(screen.getByText("Back to Login").getAttribute("href")).toBe("/login?invite=inbox");
  enter();
  await click("Solve fixture");
  await click(send);
  expect(mock.resend.mock.calls[0][0].options.emailRedirectTo).toBe(target);
});
it("invitation return preserves Google provider and chosen role only",async()=>{
  mock.params=new URLSearchParams({mode:"signup",role:"mentor",invite:"d".repeat(64)});
  mock.google.mockResolvedValue({error:null});
  render(<Login/>);
  await click("Continue with Google");
  expect(mock.google.mock.calls[0][0].options.redirectTo)
    .toBe(location.origin+"/auth/callback?provider=google&role=mentor&invite=inbox");
});
