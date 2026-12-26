import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Directory from "@/components/explore/CapabilityDirectory";
import { ACCOUNT_CAPABILITY_GROUP } from "@/lib/platform/capabilityCatalog";
import RoleSelectPage from "@/app/role-select/page";
import Login from "@/app/login/page";
import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { USER_PATHWAYS } from "@/lib/auth/userPathways";

const m = vi.hoisted(() => ({
  params: new URLSearchParams(), router: { push: vi.fn() }, getUser: vi.fn(),
  signUp: vi.fn(), oauth: vi.fn(), rpc: vi.fn(), network: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => m.router, useSearchParams: () => m.params }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/auth/screenNewPassword", () => ({ screenNewPassword: async () => null }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: {
  auth: { getUser: m.getUser, signUp: m.signUp, signInWithOAuth: m.oauth,
    onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}) }, rpc: m.rpc,
} }));
vi.mock("@hcaptcha/react-hcaptcha", () => ({
  default: ({ onVerify }: { onVerify: (value: string) => void }) =>
    <button type="button" onClick={() => onVerify("fixture")}>Solve fixture</button>,
}));

beforeEach(() => {
  vi.stubGlobal("fetch", m.network);
  vi.stubEnv("NEXT_PUBLIC_HCAPTCHA_SITE_KEY", "fixture-only");
  m.params = new URLSearchParams();
  m.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
  m.signUp.mockResolvedValue({ error: null });
  m.oauth.mockResolvedValue({ error: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
async function click(text: string) {
  await act(async () => { fireEvent.click(screen.getByText(text)); });
}

it("offers role selection in Explore and exactly the public pathways on the destination", () => {
  const directory = render(<Directory groups={[ACCOUNT_CAPABILITY_GROUP]} />);
  expect(screen.getByText("Role selection").closest("a")?.getAttribute("href")).toBe("/role-select");
  directory.unmount();
  render(<RoleSelectPage />);
  expect(screen.getAllByRole("button")).toHaveLength(15);
  expect(m.getUser).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
});

it.each(PUBLIC_ONBOARDING_ROLES)("carries the guest %s choice through signup and the confirmation URL", async role => {
  const selector = render(<RoleSelectPage />);
  await act(async () => { fireEvent.click(screen.getByRole("heading", { name: PLAYBOOK_ROLES[role].label })); });
  expect(m.router.push).toHaveBeenCalledExactlyOnceWith("/login?mode=signup&role=" + role);
  expect(m.rpc).not.toHaveBeenCalled();
  selector.unmount();
  m.params = new URL(m.router.push.mock.calls[0][0], location.origin).searchParams;
  await act(async () => { render(<Login />); });
  const selected = screen.getByRole("button", { pressed: true });
  expect(selected.textContent).toContain(USER_PATHWAYS.find(item => item.role === role)!.label);
  fireEvent.change(screen.getByLabelText("Email"), {target:{value:"guest@example.invalid"}});
  fireEvent.change(screen.getByPlaceholderText("Enter password"), {target:{value:"Synthetic fixture only!"}});
  await click("Solve fixture");
  await click("Create Account");
  expect(m.signUp).toHaveBeenCalledTimes(1);
  expect(m.signUp.mock.calls[0][0].options.data).toEqual({
    role, requested_role: role, profile_mode: role, verification_status: "email_pending",
  });
  expect(m.router.push).toHaveBeenLastCalledWith("/check-email?role=" + role);
  expect(m.network).not.toHaveBeenCalled();
});

it.each(["", "&role=admin", "&role=founder", "&role=unknown", "&role=mentor&role=scholar"])
("requires a deliberate choice on missing or invalid signup input %s", async extra => {
  m.params = new URLSearchParams("mode=signup" + extra);
  await act(async () => { render(<Login />); });
  await click("Solve fixture");
  await click("Continue with Google");
  fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
  expect(m.oauth).not.toHaveBeenCalled();
  expect(m.signUp).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { pressed:true })).toBeNull();
  expect(screen.getByRole("alert").textContent).toMatch(/choose your pathway/i);
  await click("Mentor");
  await click("Continue with Google");
  expect(m.oauth.mock.calls[0][0].options.redirectTo).toBe(location.origin + "/auth/callback?provider=google&role=mentor");
});

it("allows correction and never applies the selected role to returning Google login", async () => {
  m.params = new URLSearchParams("mode=signup&role=family");
  await act(async () => { render(<Login />); });
  await click("Community Partner");
  await click("Continue with Google");
  expect(m.oauth.mock.calls[0][0].options.redirectTo).toBe(location.origin + "/auth/callback?provider=google&role=other");
  await click("Log in");
  await click("Continue with Google");
  expect(m.oauth.mock.calls[1][0].options.redirectTo).toBe(location.origin + "/auth/callback?provider=google");
});
