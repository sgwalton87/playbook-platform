import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import ExplorePage from "@/app/explore/page";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import ProfilePrivacyPage from "@/app/profile/privacy/page";

const api = vi.hoisted(() => ({
  profile: vi.fn(), router: { replace: vi.fn() }, getUser: vi.fn(), rpc: vi.fn(), unsubscribe: vi.fn(),
  session: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => api.router, usePathname: () => "/profile/privacy",
}));
vi.mock("@/lib/supabase/server", () => ({
  requireUser: async () => ({
    user: { id: "fixture" },
    supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: api.profile }) }) }) },
  }),
}));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: api.profile }) }) }),
    rpc: api.rpc,
    auth: {
      getUser: api.getUser,
      onAuthStateChange: (listener: typeof api.session) => {
        api.session = listener;
        return { data: { subscription: { unsubscribe: api.unsubscribe } } };
      },
    },
  },
}));

const read = "get_public_profile_privacy_status";
const write = "set_public_profile_visibility";
const hidden = { profile_visibility: "private", active_consent: false, consent_version: null,
  consented_at: null, revoked_at: null };
const visible = { profile_visibility: "public", active_consent: true, consent_version: "public-profile-v1",
  consented_at: "2026-12-24T08:00:00Z", revoked_at: null };
const revoked = { ...visible, profile_visibility: "private", active_consent: false,
  revoked_at: "2026-12-25T08:00:00Z" };
const result = (row: unknown) => ({ data: [row], error: null });
const user = (id = "fixture") => ({ data: { user: { id } }, error: null });
const publish = () => screen.getByRole("button", { name: /Publish public-safe profile/ });
const withdraw = () => screen.findByRole("button", { name: "Make profile private" });
const retry = () => screen.findByRole("button", { name: "Check again" });
const calls = () => api.rpc.mock.calls.map(([name]) => name);

const profile = (role: string, id = "fixture") => ({ data: { id, role, profile_mode: null }, error: null });
beforeEach(() => {
  api.getUser.mockResolvedValue(user());
  api.profile.mockResolvedValue(profile("scholar"));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

it("withholds private claims and publication while loading", () => {
  render(<ProfilePrivacyPage />);
  expect(screen.queryByText("Your profile is private")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it.each([
  { data: null }, { data: [] }, { data: [hidden, visible] }, result({}),
  result({ ...hidden, active_consent: "false" }), result({ ...hidden, profile_visibility: "unknown" }),
  { error: { message: "internal fixture detail" } },
])("does not infer privacy from an invalid result %#", async response => {
  api.rpc.mockResolvedValueOnce(response).mockResolvedValueOnce(result(visible));
  render(<ProfilePrivacyPage />);
  await screen.findByRole("alert");
  expect(screen.queryByText("Private")).toBeNull();
  expect(screen.queryByText(/internal fixture detail/)).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(await retry());
  await withdraw();
  expect(calls()).toEqual([read, read]);
});

it("requires explicit consent and verifies publish and withdrawal before confirming either", async () => {
  api.rpc.mockResolvedValueOnce(result(hidden)).mockResolvedValueOnce(result(visible))
    .mockResolvedValueOnce(result(visible)).mockResolvedValueOnce(result(revoked)).mockResolvedValueOnce(result(revoked));
  render(<ProfilePrivacyPage />);
  const checkbox = await screen.findByRole("checkbox");
  expect(publish()).toHaveProperty("disabled", true);
  fireEvent.click(checkbox);
  fireEvent.click(publish());
  fireEvent.click(await withdraw());
  expect(await screen.findByText("Your profile is private")).toBeTruthy();
  expect(screen.getByRole("checkbox")).toHaveProperty("checked", false);
  expect(api.rpc.mock.calls).toEqual([[read], [write, { requested_public: true, requested_consent_version: "public-profile-v1" }],
    [read], [write, { requested_public: false, requested_consent_version: null }], [read]]);
});

it.each([result(visible), result(hidden), result({ ...revoked, revoked_at: null }), { data: [] }])(
  "withholds withdrawal success when a fresh read disagrees %#", async response => {
    api.rpc.mockResolvedValueOnce(result(visible)).mockResolvedValueOnce(result(revoked)).mockResolvedValueOnce(response);
    render(<ProfilePrivacyPage />);
    fireEvent.click(await withdraw());
    await screen.findByRole("alert");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Private")).toBeNull();
    expect(calls()).toEqual([read, write, read]);
  },
);

it("clears the checked box when the active account changes", async () => {
  api.rpc.mockResolvedValueOnce(result(hidden));
  render(<ProfilePrivacyPage />);
  fireEvent.click(await screen.findByRole("checkbox"));
  act(() => api.session("SIGNED_IN", user("other").data));
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(calls()).toEqual([read]);
});

it("rechecks identity before sending a publication request", async () => {
  api.rpc.mockResolvedValueOnce(result(hidden));
  render(<ProfilePrivacyPage />);
  fireEvent.click(await screen.findByRole("checkbox"));
  api.getUser.mockResolvedValue(user("other"));
  await act(async () => { fireEvent.click(publish()); });
  expect(calls()).toEqual([read]);
  expect(screen.queryByRole("checkbox")).toBeNull();
});

const learners = ["scholar", "scholar-athlete", "transition-youth"];

it.each([...PUBLIC_ONBOARDING_ROLES, "founder", "admin"])("matches Explore to the privacy screen for %s", async role => {
  api.profile.mockResolvedValue(profile(role));
  const directory = render(await ExplorePage());
  expect(Boolean(screen.queryByText("Founder Command Center"))).toBe(["founder", "admin"].includes(role));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Profile privacy" } });
  const link = screen.getByRole("link", { name: /Profile privacy/ });
  expect(link.getAttribute("href")).toBe("/profile/privacy");
  expect(link.textContent?.includes("Your OS")).toBe(learners.includes(role));
  directory.unmount();
  api.rpc.mockResolvedValueOnce(result(hidden));
  render(<ProfilePrivacyPage />);
  await screen.findByText("Your profile is private");
  expect(Boolean(screen.queryByRole("checkbox"))).toBe(learners.includes(role));
  expect(calls()).toEqual([read]);
});

it.each([profile("unknown"), profile("scholar", "other"), { data: null, error: { message: "fixture" } },
  { data: { id: "fixture", role: "scholar", profile_mode: "mentor" } }])(
  "never defaults a missing, mismatched or ineligible profile to Scholar %#", async row => {
    api.profile.mockResolvedValue(row);
    api.rpc.mockResolvedValueOnce(result(hidden));
    render(<ProfilePrivacyPage />);
    await screen.findByText("Your profile is private");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(calls()).toEqual([read]);
  });

it.each(["mentor", "scholar-athlete"])("stops publication when the saved role changes to %s after consent", async role => {
  api.rpc.mockResolvedValueOnce(result(hidden)).mockResolvedValueOnce(result(visible));
  render(<ProfilePrivacyPage />);
  fireEvent.click(await screen.findByRole("checkbox"));
  api.profile.mockResolvedValue(profile(role));
  await act(async () => { fireEvent.click(publish()); });
  expect(calls()).toEqual([read]);
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it.each(["write", "readback"])("recovers an uncertain %s with a read only", async stage => {
  const late = Promise.withResolvers<unknown>();
  api.rpc.mockResolvedValueOnce(result(visible));
  if (stage === "readback") api.rpc.mockResolvedValueOnce(result(revoked));
  api.rpc.mockReturnValueOnce(late.promise).mockResolvedValueOnce(result(visible));
  render(<ProfilePrivacyPage />);
  const button = await withdraw();
  vi.useFakeTimers();
  await act(async () => { fireEvent.click(button); await vi.advanceTimersByTimeAsync(120000); });
  expect(screen.getByRole("alert").textContent).toMatch(/couldn't confirm/);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check again" })); });
  await act(async () => late.resolve(result(revoked)));
  expect(screen.getByRole("button", { name: "Make profile private" })).toBeTruthy();
  expect(calls()).toEqual(stage === "write" ? [read, write, read] : [read, write, read, read]);
});

it("keeps withdrawal available for an older consent without offering publication", async () => {
  api.rpc.mockResolvedValueOnce(result({ ...visible, active_consent: false, consent_version: "legacy" }));
  render(<ProfilePrivacyPage />);
  await withdraw();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByText("Private")).toBeNull();
});

it("does not restore a stale public result after sign-out", async () => {
  const late = Promise.withResolvers<unknown>();
  api.rpc.mockResolvedValueOnce(result(hidden)).mockResolvedValueOnce(result(visible)).mockReturnValueOnce(late.promise);
  render(<ProfilePrivacyPage />);
  fireEvent.click(await screen.findByRole("checkbox"));
  await act(async () => { fireEvent.click(publish()); });
  act(() => api.session("SIGNED_OUT", null));
  await act(async () => late.resolve(result(visible)));
  expect(screen.queryByText("Public")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(calls()).toEqual([read, write, read]);
});

it.each(["student", "learner", "athlete", "scholar_athlete", "tay"])("resolves the saved %s alias consistently", async role => {
  api.profile.mockResolvedValue(profile(role));
  const directory = render(await ExplorePage());
  expect(screen.getByRole("link", { name: /Profile privacy/ }).textContent).toContain("Your OS");
  expect(screen.queryByText("Founder Command Center")).toBeNull();
  directory.unmount();
  api.rpc.mockResolvedValueOnce(result(hidden));
  render(<ProfilePrivacyPage />);
  await screen.findByRole("checkbox");
  expect(calls()).toEqual([read]);
});

it.each([profile("founder", "other"), profile("admin", "other"), profile("scholar", "other"),
  { ...profile("founder"), error: { message: "fixture" } }, profile("unknown")])(
  "does not personalize Explore from a mismatched or unverified role %#", async row => {
    api.profile.mockResolvedValue(row);
    render(await ExplorePage());
    expect(screen.queryByText("Founder Command Center")).toBeNull();
    expect(screen.getByRole("link", { name: /Profile privacy/ }).textContent).not.toContain("Your OS");
  },
);
