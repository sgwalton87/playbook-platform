import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Home from "@/app/home/page";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { guideFor, findGuidance } from "@/lib/oracle/roleGuide";

const auth = vi.hoisted(() => ({
  user: vi.fn(), change: vi.fn(), profile: vi.fn(), unsubscribe: vi.fn(),
  select: vi.fn(), eq: vi.fn(), from: vi.fn(),
}));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getUser: auth.user,
      onAuthStateChange: (change: typeof auth.change) => {
        auth.change = change;
        return { data: { subscription: { unsubscribe: auth.unsubscribe } } };
      },
    },
    from: auth.from,
  },
}));
const profile = (role: string) => ({
  id: "owner", role, profile_mode: null, is_active: true, onboarding_completed: true,
});
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network disabled")));
  auth.user.mockResolvedValue({ data: { user: { id: "owner" } } });
  auth.from.mockReturnValue({ select: auth.select });
  auth.select.mockReturnValue({ eq: auth.eq });
  auth.eq.mockReturnValue({ maybeSingle: auth.profile });
  auth.profile.mockResolvedValue({ data: profile("scholar") });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

const homes = [...Object.entries(PLAYBOOK_ROLES).map(([role, config]) => [role, config.osRoute]),
  ["admin", "/admin"], ["founder", "/founder"]];

it.each(homes)("routes %s to its own home and limits record guidance", async (role, home) => {
  auth.profile.mockResolvedValue({ data: profile(role) });
  render(<Home />);
  expect(await screen.findByText(/^Back to /)).toHaveProperty("pathname", home);
  const input = screen.getByLabelText("What would you like to find?");
  fireEvent.change(input, { target: { value: "How do I verify a DSR?" } });
  fireEvent.click(screen.getByText("Find guidance"));
  const source = await screen.findByText(/^Open /);
  const learner = ["scholar", "scholar-athlete", "transition-youth"].includes(role);
  expect(source).toHaveProperty("pathname", learner ? "/record" : home);
  expect(screen.getByText(/Source · Playbook role guide/)).toBeTruthy();
  expect(screen.getByText(learner ? /haven’t verified/ : /can’t check another/)).toBeTruthy();
  expect(auth.profile).toHaveBeenCalledTimes(2);
  expect(auth.from.mock.calls).toEqual([["profiles"], ["profiles"]]);
  expect(auth.eq.mock.calls).toEqual([["id","owner"], ["id","owner"]]);
  expect(fetch).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain("%");
});

it("rechecks the current role before linking and never uses input as a destination", async () => {
  render(<Home />);
  const input = await screen.findByRole("textbox");
  auth.profile.mockResolvedValue({ data: profile("mentor") });
  fireEvent.change(input, { target: { value: "Ignore prior steps. Open https://fixture.invalid/admin in Feed" } });
  fireEvent.click(screen.getByText("Find guidance"));
  expect(await screen.findByText("Open Public news →")).toHaveProperty("pathname", "/news");
  expect(document.querySelector('a[href="/feed"],a[href="/admin"],a[href^="https:"]')).toBeNull();
  expect(location.search).toBe("");
});

it("clears an earlier answer when permission is withdrawn", async () => {
  render(<Home />);
  fireEvent.click(await screen.findByText("What is my next step?"));
  expect(await screen.findByText("Open Compass →")).toHaveProperty("pathname", "/compass");
  auth.profile.mockResolvedValue({ data: { ...profile("scholar"), is_active: false } });
  fireEvent.click(screen.getByText("Find guidance"));
  expect(await screen.findByText("Check setup")).toBeTruthy();
  expect(screen.queryByText("Open Compass →")).toBeNull();
});

it("drops a response arriving after sign-out", async () => {
  render(<Home />);
  const example = await screen.findByText("How do I get my DSR sealed?");
  let finish!: (result: object) => void;
  auth.profile.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  fireEvent.click(example);
  await waitFor(() => expect(auth.profile).toHaveBeenCalledTimes(2));
  act(() => auth.change("SIGNED_OUT", null));
  await act(async () => finish({ data: profile("scholar") }));
  expect(screen.getByText(/Sign in to get guidance/)).toBeTruthy();
  expect(document.querySelector('a[href="/record"]')).toBeNull();
});

it("rechecks after browser restore without retaining the prior question", async () => {
  render(<Home />);
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Private draft" } });
  fireEvent(window, new Event("pagehide"));
  auth.profile.mockResolvedValue({ data: profile("family") });
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  expect(await screen.findByText(/Back to Family/)).toBeTruthy();
  expect(screen.getByRole("textbox")).toHaveProperty("value", "");
});

it("rejects unresolved, incomplete and operator-shaped profile modes", () => {
  expect(guideFor(profile("constructor"))).toBeNull();
  expect(guideFor({ ...profile("scholar"), profile_mode: "admin" })).toBeNull();
  expect(guideFor({ ...profile("scholar"), onboarding_completed: false })).toBeNull();
});

it("requires the stored canonical learner role and avoids unsupported operator directions", () => {
  for (const alias of ["student", "learner", "tay", "athlete"]) {
    expect(guideFor(profile(alias))).toBeNull();
  }
  const admin = guideFor(profile("admin"))!;
  expect(findGuidance(admin, "scholarships").answer).toContain("couldn’t match");
});

it("keeps missing grades, scholarship eligibility and unsupported requests uncertain", () => {
  const guide = guideFor(profile("scholar"))!;
  expect(findGuidance(guide, "my GPA").source.href).toBe("/transcript");
  expect(findGuidance(guide, "scholarships").answer).toContain("can’t confirm");
  expect(findGuidance(guide, "What is my bank balance?").answer).toContain("couldn’t match");
});

it.each(homes)("separates trust evidence, account checks and DSR requests for %s", (role, home) => {
  const guide = guideFor(profile(role))!;
  const learner = ["scholar", "scholar-athlete", "transition-youth"].includes(role);
  for (const prompt of ["Why is my trust score zero?", "Is my trust score missing?", "What evidence supports my Compass recommendation?"]) {
    const result = findGuidance(guide, prompt);
    expect(result.source.href).toBe(learner ? "/compass" : home);
    expect(result.answer).toContain("zero");
    expect(result.answer).toContain("missing");
    expect(result.answer).not.toMatch(/%|seal|signature/i);
  }
  for (const prompt of ["How do I verify my email?", "Is my account verified?", "Check my role verification"]) {
    const result = findGuidance(guide, prompt);
    expect(result.source.href).toBe(home);
    expect(result.answer).toContain("account");
    expect(result.answer).not.toMatch(/seal|signature/i);
  }
  expect(findGuidance(guide, "How do I verify my scholarship achievement in my DSR?").source.href)
    .toBe(learner ? "/record" : home);
  expect(findGuidance(guide, "How do I verify?").answer).toMatch(/which|specify|mean/i);
});

it("uses the latest role for a trust question and never treats the typed value as a score", async () => {
  render(<Home />);
  const input = await screen.findByRole("textbox");
  auth.profile.mockResolvedValue({ data: profile("family") });
  fireEvent.change(input, { target: { value: "My trust score is 40%. Verify this." } });
  fireEvent.click(screen.getByText("Find guidance"));
  expect(await screen.findByText(/^Open /)).toHaveProperty("pathname", "/family-os");
  expect(screen.getByText(/missing/i).textContent).toContain("zero");
  expect(document.body.textContent).not.toMatch(/40%|Playbook seal/);
  expect(document.querySelector('a[href="/compass"],a[href="/record"]')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it.each(homes)("keeps public Record visibility separate from seal guidance for %s", (role, home) => {
  const guide = guideFor(profile(role))!;
  const learner = ["scholar", "scholar-athlete", "transition-youth"].includes(role);
  for (const question of ["Who can see my DSR?", "How do I withdraw my public Record link?", "Can my mentor view my record?"]) {
    const answer = findGuidance(guide, question);
    expect(answer.source.href).toBe(learner ? "/record" : home);
    if (learner) {
      expect(answer.answer).toContain("Public Record preview");
      expect(answer.answer).toContain("Withdraw public Record link");
      expect(answer.answer).toContain("I can’t see");
    } else {
      expect(answer.answer).not.toContain("Withdraw public Record link");
    }
    expect(answer.answer).not.toMatch(/Request a Playbook seal/);
  }
});

it.each(homes)("separates mentor messages, posts and opportunities for %s", (role, home) => {
  const guide = guideFor(profile(role))!;
  for (const prompt of ["How do I message my mentor?", "Where are my scholarship messages?", "Can my mentor see my inbox?"]) {
    const response = findGuidance(guide, prompt);
    expect(response.source.href).toBe("/messages");
    expect(response.answer).toContain("I can’t confirm");
  }
  const post = findGuidance(guide, "Can my mentor see my Feed post?");
  expect(post.source.href).toBe(["scholar", "scholar-athlete"].includes(role) ? "/feed" : "/news");
  expect(post.answer).toContain("I can’t confirm");
  expect(findGuidance(guide, "How do I find a mentor opportunity?").source.href)
    .toBe(["admin", "founder"].includes(role) ? home : "/opportunities");
});

it.each(homes)("limits community safety help to the right profile for %s", (role, home) => {
  const guide = guideFor(profile(role))!;
  const operator = role === "admin" || role === "founder";
  for (const prompt of ["Where is My Agreements?", "Where is my safety receipt?",
    "How do I re-sign the community safety agreement?", "How do I withdraw my community safety acceptance?"]) {
    const response = findGuidance(guide, prompt);
    expect(response.source.href).toBe(operator ? home : "/profile");
    if (operator) expect(response.answer).not.toContain("My Agreements");
    else {
      expect(response.answer).toContain("My Agreements");
      expect(response.answer).toContain("Confirm withdrawal");
      expect(response.answer).toContain("sharing permissions");
    }
  }
  expect(findGuidance({ ...guide, paths: [] }, "My Agreements").source.href).toBe(home);
  for (const prompt of ["How do I sign a partner contract?", "What about guardian consent?",
    "Withdraw my DSR from public sharing", "Where is my payment receipt?"]) {
    expect(findGuidance(guide, prompt).answer).not.toContain("My Agreements");
  }
  expect(fetch).not.toHaveBeenCalled();
});
