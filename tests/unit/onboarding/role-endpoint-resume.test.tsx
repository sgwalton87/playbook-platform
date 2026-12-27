import { getRoleOnboardingCompletionContract } from "@/lib/onboarding/completionRegistry";
import { getCapabilityCatalog } from "@/lib/platform/capabilityCatalog";
import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import StartPage from "@/app/start/page";
import { getOnboardingSteps } from "@/lib/onboarding/engine";

const { from, router, params, rpc } = vi.hoisted(() => ({
  from: vi.fn(), rpc: vi.fn(), router: { replace: vi.fn() }, params: new URLSearchParams(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => params }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/brand/PlaybookLogo", () => ({ default: () => null }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { from, rpc, auth: { onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}), getUser: async () => ({ data: { user: { id: "fixture" } } }) } },
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each(PUBLIC_ONBOARDING_ROLES)("resumes %s at the correct endpoint and rejects a mismatched dashboard", async role => {
  const slug = role === "other" ? "community-partner" : role;
  const destination = PLAYBOOK_ROLES[role].osRoute;
  params.set("first", "1");
  params.set("role", role);
  const finalStep = getOnboardingSteps(role).length - 1;
  let profile: Record<string, unknown> = {
    id: "fixture", role, profile_mode: role, full_name: "Synthetic Example",
    community_safety_policy_version: "old", community_safety_agreed: true,
    onboarding_data: { onboarding_step_index: finalStep, community_safety_agreed: true },
  };
  from.mockImplementation((table: string) => {
    const chain = {
      select: () => chain, eq: () => chain,
      in: async () => ({ data: [] }),
      maybeSingle: async () => ({ data: profile, error: null }),
      upsert: async (payload: Record<string, unknown>) => {
        if (table === "profiles") profile = { ...profile, ...payload };
        return { error: null };
      },
    };
    return chain;
  });
  const receipt = "11111111-1111-4111-8111-111111111111";
  let saved = false;
  let releaseRead!: () => void;
  const pendingRead = new Promise<void>(resolve => { releaseRead = resolve; });
  rpc.mockImplementation(async (name, args) => {
    expect(name).toBe("onboarding_safety_choice");
    expect(args.expected_role).toBe(role);
    expect(args.expected_owner).toBe("fixture");
    expect(args.prior_receipt).toBe(args.choice === "read" || !saved ? null : receipt);
    if (args.choice === "read") await pendingRead;
    if (args.choice === "accept") saved = true;
    return { error: null, data: {role, owner: "fixture", version: args.expected_version,
      at: saved ? "2026-12-24T00:00:00Z" : null, receipt: saved ? receipt : null,
      decision: saved ? "accept" : "review"} };
  });
  const {state} = getRoleOnboardingCompletionContract(role);
  const pending = {ok:true, role, destination, onboardingSubmitted:true,
    onboardingCompletedAt:"2026-12-24T03:00:00Z",
    activationState:state === "implemented" ? "pending-pbos-activation" : state};
  const submit = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ destination: role === "scholar" ? "/family-os" : "/dashboard" }) })
    .mockResolvedValueOnce(Response.json(pending, {status:202}));
  vi.stubGlobal("fetch", submit);
  const finish = () => screen.getByRole("button", { name: "Finish + Create Profile" });
  const consent = () => screen.findByRole("checkbox", { name: /I have read and agree/i });
  const first = render(<StartPage />);
  await screen.findByText("Checking your saved choice…");
  expect(first.container.querySelectorAll("datalist")).toHaveLength(0);
  expect(screen.queryByRole("checkbox", { name: /I have read and agree/i })).toBeNull();
  expect(finish()).toHaveProperty("disabled", true);
  expect(submit).not.toHaveBeenCalled();
  await act(async () => { releaseRead(); });
  const box = await consent();
  expect(box).toHaveProperty("checked", false);
  expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
  expect(finish()).toHaveProperty("disabled", true);
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(box);
  fireEvent.click(finish());
  expect((await screen.findByRole("alert")).textContent).toContain("does not match");
  expect(router.replace).not.toHaveBeenCalled();
  expect(profile.onboarding_completed).not.toBe(true);

  first.unmount();
  render(<StartPage />);
  expect(await consent()).toHaveProperty("checked", true);
  fireEvent.click(finish());
  const proceed = await screen.findByRole("button", {name:"Open my workspace"});
  expect(screen.getByRole("status").textContent).toMatch(/pending|approval|relationship/i);
  expect(router.replace).not.toHaveBeenCalled();
  fireEvent.click(proceed);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(destination), { timeout: 4000 });
  expect(router.replace).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledTimes(2);
  for (const [url, options] of submit.mock.calls) {
    expect(url).toBe(`/api/pbos/onboarding/${slug}`);
    expect(options.method).toBe("POST");
    expect(options.headers["X-Playbook-Safety-Receipt"]).toBe(receipt);
  }
}, 10_000);

it("mounts only the suggestions needed by each saved Scholar step", async () => {
  params.set("first", "1");
  params.set("role", "scholar");
  const steps = getOnboardingSteps("scholar");
  const start = steps.findIndex(step => step.fields.some(field => field.type === "activity-list"));
  expect(start).toBeGreaterThan(1);
  from.mockImplementation(() => {
    const chain = {
      select: () => chain, eq: () => chain,
      in: async () => ({ data: [] }),
      maybeSingle: async () => ({ data: {
        id: "fixture", role: "scholar", profile_mode: "scholar",
        onboarding_data: { onboarding_step_index: start },
      }, error: null }),
    };
    return chain;
  });
  const { container } = render(<StartPage />);
  await screen.findByRole("heading", { name: steps[start].title });
  const lists = () => Array.from(container.querySelectorAll("datalist"), node => node.id).sort();
  expect(lists()).toEqual(["activity-options"]);
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(lists()).toEqual(["career-options"]);
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(lists()).toEqual(["college-options", "district-options"]);
  for (const field of container.querySelectorAll<HTMLInputElement>("input[list]")) {
    expect(field.list?.options.length).toBeGreaterThan(0);
  }
});

it.each(["scholar", "scholar-athlete", "transition-youth"] as const)(
  "saves %s activity details in the profile without publishing a suggestion",
  async role => {
    params.set("first", "1");
    params.set("role", role);
    const steps = getOnboardingSteps(role);
    const start = steps.findIndex(step => step.fields.some(field => field.type === "activity-list"));
    expect(start).toBeGreaterThan(0);
    const insert = vi.fn(async () => ({ error: null }));
    const upsert = vi.fn<(payload: unknown) => Promise<{ error: null }>>().mockResolvedValue({ error: null });
    from.mockImplementation((table: string) => {
      const chain = {
        select: () => chain, eq: () => chain,
        in: async () => ({ data: [] }),
        maybeSingle: async () => ({ data: {
          id: "fixture", role, profile_mode: role,
          onboarding_data: { onboarding_step_index: start },
        }, error: null }),
        insert: table === "onboarding_options" ? insert : undefined,
        upsert: table === "profiles" ? upsert : undefined,
      };
      return chain;
    });
    render(<StartPage />);
    await screen.findByRole("heading", { name: steps[start].title });
    expect(screen.getByText("No activity entries added yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "Fixture robotics" } });
    fireEvent.change(screen.getByLabelText("Mentor / Supervisor"), { target: { value: "Fixture mentor" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Entry" }));
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Next Play/ }));
    await screen.findByRole("heading", { name: steps[start + 1].title });
    expect(upsert.mock.calls.at(-1)?.[0]).toMatchObject({
      id: "fixture",
      onboarding_data: {
        onboarding_step_index: start + 1,
        activities: [expect.objectContaining({ activity: "Fixture robotics", supervisor: "Fixture mentor" })],
      },
    });
    expect(insert).not.toHaveBeenCalled();
  },
);

it("keeps custom academic and career answers in the Scholar profile across blur, autosave and return", async () => {
  params.set("first", "1");
  params.set("role", "scholar");
  const start = getOnboardingSteps("scholar").findIndex(step => step.id === "scholar-academic");
  expect(start).toBeGreaterThan(0);
  let saved: Record<string, unknown> = { onboarding_step_index: start };
  const insert = vi.fn(async () => ({ error: null }));
  from.mockImplementation(() => {
    const chain = {
      select: () => chain, eq: () => chain,
      in: async () => ({ data: [{ type: "college", value: "Another account's school" }] }),
      maybeSingle: async () => ({ data: {
        id: "fixture", role: "scholar", profile_mode: "scholar", onboarding_data: saved,
      }, error: null }),
      insert,
      upsert: async (payload: { onboarding_data: Record<string, unknown> }) => {
        saved = payload.onboarding_data;
        return { error: null };
      },
    };
    return chain;
  });
  const enter = (field: HTMLElement, value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
  };
  const first = render(<StartPage />);
  enter(await screen.findByLabelText("Dream school"), "Fixture College");
  enter(screen.getByLabelText("California school district"), "Fixture District");
  enter(screen.getByPlaceholderText("1. Start typing a college..."), "Fixture Institute");
  await waitFor(() => expect(saved).toMatchObject({
    school_district: "Fixture District", dream_school: "Fixture College", top_schools: ["Fixture Institute"],
  }), { timeout: 3000 });
  fireEvent.click(screen.getByRole("button", { name: /Next Play/ }));
  enter(await screen.findByLabelText("Career interest"), "Fixture career");
  fireEvent.click(screen.getByRole("button", { name: /Next Play/ }));
  await screen.findByText("No activity entries added yet.");
  expect(insert).not.toHaveBeenCalled();
  first.unmount();
  render(<StartPage />);
  await screen.findByText("No activity entries added yet.");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByLabelText("Career interest")).toHaveProperty("value", "Fixture career");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByLabelText("Dream school")).toHaveProperty("value", "Fixture College");
  expect(screen.getByLabelText("California school district")).toHaveProperty("value", "Fixture District");
  const names = Array.from(document.querySelectorAll("#college-options option"), o => o.getAttribute("value"));
  expect(names).toEqual(expect.arrayContaining(["Fixture College", "Fixture Institute", "UCLA"]));
  expect(names).not.toContain("Another account's school");
  expect(from).not.toHaveBeenCalledWith("onboarding_options");
});

it.each([
  "scholar-athlete", "transition-youth", "athlete-abroad", "educator", "high-school-counselor", "district",
] as const)("keeps the district private through %s step navigation", async role => {
  const steps = getOnboardingSteps(role);
  const start = steps.findIndex(step => step.fields.some(field => field.key === "school_district"));
  expect(start).toBeGreaterThan(0);
  const label = steps[start].fields.find(field => field.key === "school_district")!.label;
  params.set("first", "1");
  params.set("role", role);
  const upsert = vi.fn<(payload: unknown) => Promise<{ error: null }>>().mockResolvedValue({ error: null });
  from.mockImplementation(() => {
    const chain = {
      select: () => chain, eq: () => chain, upsert,
      maybeSingle: async () => ({ data: {
        id: "fixture", role, profile_mode: role,
        onboarding_data: { onboarding_step_index: start, school_district: "Original district" },
      }, error: null }),
    };
    return chain;
  });
  rpc.mockImplementation(async (_, args) => ({
    error: null, data: { role, owner: "fixture", version: args.expected_version,
      at: null, receipt: null, decision: "review" },
  }));
  render(<StartPage />);
  const input = await screen.findByLabelText(label);
  expect(input).toHaveProperty("value", "Original district");
  fireEvent.change(input, { target: { value: "Fixture district" } });
  fireEvent.click(screen.getByRole("button", { name: /Next Play/ }));
  await screen.findByRole("heading", { name: steps[start + 1].title });
  expect(upsert.mock.calls.at(-1)?.[0]).toMatchObject({
    id: "fixture", onboarding_data: { school_district: "Fixture district", onboarding_step_index: start + 1 },
  });
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByLabelText(label)).toHaveProperty("value", "Fixture district");
  expect(from).not.toHaveBeenCalledWith("onboarding_options");
  expect(rpc.mock.calls.every(([, args]) => args.choice === "read")).toBe(true);
});

function resumeFixture(start: number) {
  params.set("first", "1");
  params.set("role", "scholar");
  let saved = { onboarding_step_index: start, full_name: "Fixture Scholar" };
  const upsert = vi.fn(async ({ onboarding_data }: { onboarding_data: typeof saved }) => {
    saved = onboarding_data;
    return { error: null };
  });
  from.mockImplementation(() => {
    const chain = {
      select: () => chain, eq: () => chain, upsert,
      maybeSingle: async () => ({ data: {
        id: "fixture", role: "scholar", profile_mode: "scholar", onboarding_data: saved,
      }, error: null }),
    };
    return chain;
  });
  return { upsert, position: () => saved.onboarding_step_index };
}

it("remembers Back without requiring an answer change and resumes on the displayed step", async () => {
  const steps = getOnboardingSteps("scholar");
  const start = steps.findIndex(step => step.id === "scholar-activities");
  const fixture = resumeFixture(start);
  const first = render(<StartPage />);
  await screen.findByRole("heading", { name: steps[start].title });
  expect(fixture.upsert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(fixture.position()).toBe(start - 1), { timeout: 2200 });
  expect(fixture.upsert).toHaveBeenCalledTimes(1);
  first.unmount();
  render(<StartPage />);
  await screen.findByRole("heading", { name: steps[start - 1].title });
  expect(rpc).not.toHaveBeenCalled();
});

it("keeps both final saves on the agreement step when activation fails after navigation", async () => {
  const steps = getOnboardingSteps("scholar");
  const final = steps.length - 1;
  const fixture = resumeFixture(final - 1);
  const receipt = "11111111-1111-4111-8111-111111111111";
  let accepted = false;
  rpc.mockImplementation(async (_, args) => {
    if (args.choice === "accept") accepted = true;
    return { error: null, data: {
      role: "scholar", owner: "fixture", version: args.expected_version,
      at: accepted ? "2026-12-24T00:00:00Z" : null, receipt: accepted ? receipt : null,
      decision: accepted ? "accept" : "review",
    }};
  });
  const submit = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "Fixture unavailable" }) });
  vi.stubGlobal("fetch", submit);
  const first = render(<StartPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Next Play/ }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /I have read and agree/i }));
  fireEvent.click(screen.getByRole("button", { name: /Finish/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("couldn’t confirm setup");
  expect(screen.queryByText(/Fixture unavailable/)).toBeNull();
  expect(fixture.upsert.mock.calls.map(([p]) => p.onboarding_data.onboarding_step_index)).toEqual([final, final, final]);
  expect(router.replace).not.toHaveBeenCalled();
  first.unmount();
  render(<StartPage />);
  expect(await screen.findByRole("checkbox", { name: /I have read and agree/i })).toHaveProperty("checked", true);
  expect(submit).toHaveBeenCalledTimes(1);
});

it("clears the previous draft before checking a changed role and never saves it to that pathway", async () => {
  const steps = getOnboardingSteps("scholar");
  const start = steps.findIndex(step => step.id === "scholar-activities");
  const fixture = resumeFixture(start);
  const view = render(<StartPage />);
  await screen.findByRole("heading", { name: steps[start].title });
  params.set("role", "mentor");
  view.rerender(<StartPage />);
  expect(screen.queryByText(steps[start].title)).toBeNull();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?error=role_mismatch"));
  expect(screen.getByRole("alert").textContent).toContain("different registered pathway");
  expect(screen.queryByRole("button", { name: /Next Play|Finish/ })).toBeNull();
  expect(fixture.upsert).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it.each(["unknown-pathway", "admin"])("shows a safe recovery link for unsupported onboarding role %s", role => {
  params.set("first", "1");
  params.set("role", role);
  render(<StartPage />);
  expect(screen.getByRole("alert").textContent).toContain("onboarding link");
  expect(screen.getByRole("link", { name: "Open my saved pathway" }).getAttribute("href")).toBe("/start");
  expect(from).not.toHaveBeenCalled();
});

it("identifies the current role step without marking skipped steps complete", async () => {
  const steps = getOnboardingSteps("scholar");
  const start = steps.findIndex(step => step.id === "scholar-academic");
  resumeFixture(start);
  const view = render(<StartPage />);
  await screen.findByRole("heading", { name: steps[start].title });
  fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
  await screen.findByRole("heading", { name: steps[start + 1].title });
  expect(screen.getByText(`Step ${start + 2} of ${steps.length}`)).toBeTruthy();
  const active = view.container.querySelectorAll('[aria-current="step"]');
  expect(active).toHaveLength(1);
  expect(active[0].textContent).toContain(steps[start + 1].title.split(".")[0]);
  expect(screen.queryByText(/% complete/i)).toBeNull();
});

const pauseButton = () => screen.getByRole("button", { name: "Save and pause" });

it.each(PUBLIC_ONBOARDING_ROLES)("pauses %s on the current step without completing setup", async role => {
  const steps = getOnboardingSteps(role);
  const start = 1;
  params.set("first", "1");
  params.set("role", role);
  const upsert = vi.fn(async () => ({ error: null }));
  const chain = {
    select: () => chain, eq: () => chain, upsert,
    maybeSingle: async () => ({ data: {
      id: "fixture", role, profile_mode: role, onboarding_data: { onboarding_step_index: start },
    }, error: null }),
  };
  from.mockReturnValue(chain);
  vi.stubGlobal("fetch", vi.fn());
  render(<StartPage />);
  await screen.findByRole("heading", { name: steps[start].title });
  fireEvent.click(pauseButton());
  await screen.findByRole("heading", { name: "Setup paused" });
  expect(screen.getByText(/Saved step/i).textContent).toContain(PLAYBOOK_ROLES[role].osLabel);
  expect(screen.getByRole("button", { name: "Resume setup" })).toBeTruthy();
  expect(upsert).toHaveBeenCalledTimes(1);
  expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
    id: "fixture", onboarding_data: expect.objectContaining({ onboarding_step_index: start }),
  }), { onConflict: "id" });
  expect(fetch).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

it("pauses immediately after editing and restores the latest answer on return", async () => {
  const start = getOnboardingSteps("scholar").findIndex(s => s.id === "scholar-academic");
  const fixture = resumeFixture(start);
  const view = render(<StartPage />);
  fireEvent.change(await screen.findByLabelText("Dream school"), { target: { value: "Fixture College" } });
  fireEvent.click(pauseButton());
  await screen.findByRole("heading", { name: "Setup paused" });
  expect(screen.queryByDisplayValue("Fixture College")).toBeNull();
  expect(fixture.upsert).toHaveBeenCalledTimes(1);
  view.unmount();
  render(<StartPage />);
  expect(await screen.findByLabelText("Dream school")).toHaveProperty("value", "Fixture College");
});

it("keeps the draft visible after a failed pause and lets the user retry", async () => {
  const fixture = resumeFixture(getOnboardingSteps("scholar").findIndex(s => s.id === "scholar-academic"));
  fixture.upsert.mockRejectedValueOnce(new Error("fixture offline"));
  render(<StartPage />);
  fireEvent.change(await screen.findByLabelText("Dream school"), { target: { value: "Fixture College" } });
  fireEvent.click(pauseButton());
  expect((await screen.findByRole("alert")).textContent).toContain("couldn’t pause");
  expect(screen.getByDisplayValue("Fixture College")).toBeTruthy();
  fireEvent.click(pauseButton());
  await screen.findByRole("heading", { name: "Setup paused" });
  expect(fixture.upsert).toHaveBeenCalledTimes(2);
});

it("pauses without recording an unchecked or unsent safety decision", async () => {
  const start = getOnboardingSteps("scholar").length - 1;
  const fixture = resumeFixture(start);
  rpc.mockImplementation(async (_name, args) => ({ error: null, data: {
    role: "scholar", owner: "fixture", version: args.expected_version,
    at: null, receipt: null, decision: "review",
  } }));
  render(<StartPage />);
  fireEvent.click(await screen.findByRole("checkbox", { name: /I have read and agree/i }));
  fireEvent.click(pauseButton());
  await screen.findByRole("heading", { name: "Setup paused" });
  expect(fixture.position()).toBe(start);
  expect(fixture.upsert.mock.calls[0][0].onboarding_data).not.toMatchObject({ community_safety_agreed: true });
  expect(rpc.mock.calls.map(call => call[1].choice)).toEqual(["read"]);
});

it("drains a slow autosave before pausing with newer answers", async () => {
  const fixture = resumeFixture(getOnboardingSteps("scholar").findIndex(s => s.id === "scholar-academic"));
  let release!: () => void;
  fixture.upsert.mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve({ error: null });
  }));
  render(<StartPage />);
  const school = await screen.findByLabelText("Dream school");
  fireEvent.change(school, { target: { value: "Earlier College" } });
  await waitFor(() => expect(fixture.upsert).toHaveBeenCalledTimes(1), { timeout: 2500 });
  fireEvent.change(school, { target: { value: "Latest College" } });
  fireEvent.click(pauseButton());
  expect(pauseButton()).toHaveProperty("disabled", true);
  expect(screen.queryByText("Setup paused")).toBeNull();
  expect(fixture.upsert).toHaveBeenCalledTimes(1);
  await act(async () => release());
  await screen.findByRole("heading", { name: "Setup paused" });
  expect(fixture.upsert).toHaveBeenCalledTimes(2);
  expect(fixture.upsert.mock.calls[1][0].onboarding_data).toMatchObject({ dream_school: "Latest College" });
});

it("discards a late pause response when the session is invalidated", async () => {
  const fixture = resumeFixture(1);
  let release!: () => void;
  fixture.upsert.mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve({ error: null });
  }));
  render(<StartPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Save and pause" }));
  await waitFor(() => expect(fixture.upsert).toHaveBeenCalledTimes(1));
  act(() => { window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
  await act(async () => release());
  expect(screen.getByRole("alert").textContent).toContain("session changed");
  expect(screen.queryByText("Setup paused")).toBeNull();
  expect(router.replace).toHaveBeenCalledWith("/login");
});

it("protects unfinished activity details from pause, skip and step navigation", async () => {
  const start = getOnboardingSteps("scholar").findIndex(s => s.id === "scholar-activities");
  const fixture = resumeFixture(start);
  render(<StartPage />);
  const hours = await screen.findByPlaceholderText("ex: 25");
  fireEvent.change(hours, { target: { value: "12" } });
  for (const name of ["Save and pause", "Back", "Next Play →", "Skip for now"]) {
    expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
  }
  expect(screen.getByText(/This entry isn’t saved yet/)).toBeTruthy();
  fireEvent.change(hours, { target: { value: "" } });
  expect(pauseButton()).toHaveProperty("disabled", false);
  fireEvent.change(screen.getByLabelText("Activity"), { target: { value: "Fixture robotics" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Entry" }));
  fireEvent.click(pauseButton());
  await screen.findByRole("heading", { name: "Setup paused" });
  expect(fixture.upsert.mock.calls[0][0].onboarding_data).toMatchObject({
    activities: [expect.objectContaining({ activity: "Fixture robotics" })],
  });
});

it("persists an undo while the first autosave is still in flight", async () => {
  const fixture = resumeFixture(getOnboardingSteps("scholar").findIndex(s => s.id === "scholar-academic"));
  let release!: () => void;
  fixture.upsert.mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve({ error: null });
  }));
  render(<StartPage />);
  const school = await screen.findByLabelText("Dream school");
  fireEvent.change(school, { target: { value: "Discarded College" } });
  await waitFor(() => expect(fixture.upsert).toHaveBeenCalledTimes(1), { timeout: 2500 });
  fireEvent.change(school, { target: { value: "" } });
  await act(async () => release());
  expect(screen.queryByText(/Progress saved/)).toBeNull();
  await waitFor(() => expect(fixture.upsert).toHaveBeenCalledTimes(2), { timeout: 2500 });
  expect(fixture.upsert.mock.calls[1][0].onboarding_data).toMatchObject({ dream_school: "" });
  expect(await screen.findByText(/Progress saved/)).toBeTruthy();
}, 7000);

it("explains how to pause and which unfinished entries autosave excludes in the catalog", () => {
  const account = getCapabilityCatalog().find(group => group.id === "account")!;
  const setup = account.items.find(item => item.label === "Onboarding")!;
  const autosave = account.items.find(item => item.label === "Onboarding autosave")!;
  expect(setup.href).toBe("/start");
  expect(setup.description).toContain("Save and pause");
  expect(autosave.description).toContain("Add Entry");
  expect(autosave.href).toBeUndefined();
});

it.each([/Next Play/, /Skip for now/, /^Back$/])("moves keyboard focus on explicit step navigation via %s", async name => {
  const steps = getOnboardingSteps("scholar");
  const start = steps.findIndex(step => step.id === "scholar-activities");
  const fixture = resumeFixture(start);
  render(<StartPage />);
  const initial = await screen.findByRole("heading", { name: steps[start].title });
  expect(document.activeElement === initial).toBe(false);
  const button = screen.getByRole("button", {name});
  button.focus();
  const destination = start + (button.textContent === "Back" ? -1 : 1);
  await act(async () => { fireEvent.click(button); });
  const heading = await screen.findByRole("heading", { name: steps[destination].title });
  expect(document.activeElement === heading).toBe(true);
  expect(heading.tabIndex).toBe(-1);
  const pause = screen.getByRole("button", {name:"Save and pause"});
  pause.focus();
  await waitFor(() => expect(fixture.position()).toBe(destination), { timeout: 2200 });
  expect(document.activeElement === pause).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
});
