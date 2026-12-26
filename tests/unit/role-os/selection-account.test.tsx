import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import Selector from "@/app/role-select/page";
import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";

const m = vi.hoisted(() => ({
  auth: vi.fn(), read: vi.fn(), rpc: vi.fn(), subscribe: vi.fn(), network: vi.fn(),
  router: { push: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => m.router }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: {
  auth: { getUser: m.auth, onAuthStateChange: m.subscribe }, rpc: m.rpc,
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: m.read }) }) }),
} }));
const user = { id: "synthetic", email_confirmed_at: "2026-12-25T03:00:00Z" };
const profile = (role: string, done = false) => ({ data: {
  id: user.id, is_active: true, is_admin: false, role, profile_mode: role, onboarding_completed: done,
}, error: null });

beforeEach(() => {
  vi.stubGlobal("fetch", m.network);
  m.auth.mockResolvedValue({ data: { user }, error:null });
  m.subscribe.mockReturnValue({ data: { subscription: { unsubscribe() {} } } });
  m.read.mockResolvedValue(profile("family"));
  m.rpc.mockResolvedValue({ data:"scholar", error:null });
  render(<Selector />);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks(); });
async function select(label: string) {
  await act(async () => { fireEvent.click(screen.getByRole("heading", { name: label })); });
}
async function confirm() {
  await act(async () => { fireEvent.click(screen.getByRole("button", {name:"Change pathway"})); });
}

it.each(PUBLIC_ONBOARDING_ROLES)("resumes the saved %s draft without rewriting verification", async role => {
  m.read.mockResolvedValue(profile(role));
  await select(PLAYBOOK_ROLES[role].label);
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.router.push).toHaveBeenCalledExactlyOnceWith("/start?first=1&role=" + role);
});

it.each(PUBLIC_ONBOARDING_ROLES)("opens only the saved %s destination after setup", async role => {
  m.read.mockResolvedValue(profile(role,true));
  await select(PLAYBOOK_ROLES[role].label);
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.router.push).toHaveBeenCalledExactlyOnceWith(PLAYBOOK_ROLES[role].osRoute);
});

it("keeps a completed pathway locked and offers its own workspace", async () => {
  m.read.mockResolvedValue(profile("family",true));
  await select("Scholar");
  expect(screen.getByRole("alert").textContent).toContain("Parent / Guardian");
  expect(screen.getByRole("link", {name:"Open my workspace"}).getAttribute("href")).toBe("/family-os");
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.router.push).not.toHaveBeenCalled();
});

it("explains the reset and allows cancellation without changing the profile", async () => {
  await select("Scholar");
  expect(screen.getByText(/reset.*verification/i)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name:"Keep my pathway"}));
  expect(screen.queryByRole("button", {name:"Change pathway"})).toBeNull();
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.router.push).not.toHaveBeenCalled();
});

it("rechecks before changing a draft and reads back the new pathway", async () => {
  await select("Scholar");
  expect(m.rpc).not.toHaveBeenCalled();
  m.read.mockResolvedValueOnce(profile("family")).mockResolvedValue(profile("scholar"));
  await confirm();
  expect(m.rpc).toHaveBeenCalledExactlyOnceWith("select_playbook_role", { desired_role:"scholar" });
  expect(m.read).toHaveBeenCalledTimes(3);
  expect(m.router.push).toHaveBeenCalledExactlyOnceWith("/start?first=1&role=scholar");
});

it.each(["missing", "inactive", "staff", "unverified", "other account", "unknown role", "authentication error"])("stops on %s", async mode => {
  const row = profile("family").data;
  if (mode === "missing") m.read.mockResolvedValue({data:null});
  else if (mode === "unverified") m.auth.mockResolvedValue({data:{user:{id:user.id}}});
  else if (mode === "authentication error") m.auth.mockResolvedValue({data:{user},error:new Error("private")});
  else {
    if (mode === "staff") row.is_admin = true;
    if (mode === "inactive") row.is_active = false;
    if (mode === "other account") row.id = "different";
    if (mode === "unknown role") row.profile_mode = "unsupported";
    m.read.mockResolvedValue({data:row});
  }
  await select("Scholar");
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.router.push).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).not.toContain("private");
});

it.each(["identity", "saved role", "completed"])("refuses a change after the %s changes", async mode => {
  await select("Scholar");
  if (mode === "identity") m.auth.mockResolvedValue({data:{user:{...user,id:"second"}}});
  else m.read.mockResolvedValue(mode === "completed" ? profile("family",true) : profile("coach"));
  await confirm();
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.router.push).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeTruthy();
});

it.each(["wrong receipt", "stale read", "provider", "rejected", "timeout", "signed out"])("does not advance or replay after %s", async mode => {
  await select("Scholar");
  vi.useFakeTimers();
  let finish!: () => void;
  if (mode === "wrong receipt") m.rpc.mockResolvedValue({ data:"mentor" });
  if (mode === "provider") m.rpc.mockResolvedValue({ error:{message:"private"} });
  if (mode === "rejected") m.rpc.mockRejectedValue(new Error("private"));
  if (mode === "timeout" || mode === "signed out") {
    m.rpc.mockReturnValue(new Promise(resolve => { finish = () => resolve({data:"scholar"}); }));
  }
  await confirm();
  if (mode === "signed out") await act(async () => { m.subscribe.mock.calls[0][0]("SIGNED_OUT", null); });
  await act(async () => { await vi.advanceTimersByTimeAsync(121000); });
  if (finish) await act(async () => { finish(); });
  expect(m.rpc).toHaveBeenCalledTimes(1);
  expect(m.router.push).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).not.toContain("private");
  expect(screen.queryByRole("button", {name:"Change pathway"})).toBeNull();
  expect(m.network).not.toHaveBeenCalled();
});

it.each([
  ["counselor", "High School Counselor", "/counselor-os"],
  ["high-school-coach", "High School Coach", "/coach-os"],
  ["recruiter", "College Coach / Recruiter", "/recruiting-os"],
  ["admissions", "College Admissions", "/admissions-os"],
  ["tay", "Transition-Aged Youth", "/transition-youth-os"],
  ["community-partner", "Community Partner", "/community-partner-os"],
])("recognizes the saved %s alias without changing identity", async (legacy, label, destination) => {
  m.read.mockResolvedValue(profile(legacy, true));
  await select(label);
  expect(m.router.push).toHaveBeenCalledExactlyOnceWith(destination);
  expect(m.rpc).not.toHaveBeenCalled();
});

it("ignores a late identity after the account changes during lookup", async () => {
  let finish!: () => void;
  m.auth.mockReturnValue(new Promise(resolve => { finish = () => resolve({data:{user}}); }));
  await select("Scholar");
  await act(async () => {
    m.subscribe.mock.calls[0][0]("SIGNED_IN", { user: { id: "replacement" } });
    finish();
  });
  expect(m.read).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.router.push).not.toHaveBeenCalled();
});

it.each([
  {role:" Admin "}, {role:"FOUNDER"}, {is_admin:null}, {profile_mode:""},
])("blocks a public pathway masking an ineligible profile %j", async fields => {
  m.read.mockResolvedValue({data:{...profile("family").data, ...fields}, error:null});
  await select("Parent / Guardian");
  expect(m.router.push).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeTruthy();
});
