import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import StartPage from "@/app/start/page";
import { getOnboardingSteps } from "@/lib/onboarding/engine";

const { from, router, params } = vi.hoisted(() => ({
  from: vi.fn(), router: { replace: vi.fn() }, params: new URLSearchParams(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => params }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/brand/PlaybookLogo", () => ({ default: () => null }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { from, auth: { getUser: async () => ({ data: { user: { id: "fixture" } } }) } },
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
    onboarding_data: { onboarding_step_index: finalStep },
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
  const submit = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ destination: role === "scholar" ? "/family-os" : "/dashboard" }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ destination }) });
  vi.stubGlobal("fetch", submit);
  const finish = () => screen.getByRole("button", { name: "Finish + Create Profile" });
  const consent = () => screen.findByRole("checkbox", { name: /I have read and agree/i });
  const first = render(<StartPage />);
  fireEvent.click(await consent());
  fireEvent.click(finish());
  expect((await screen.findByRole("alert")).textContent).toContain("does not match");
  expect(router.replace).not.toHaveBeenCalled();
  expect(profile.onboarding_completed).not.toBe(true);

  first.unmount();
  render(<StartPage />);
  expect(await consent()).toHaveProperty("checked", true);
  fireEvent.click(finish());
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(destination), { timeout: 4000 });
  expect(router.replace).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledTimes(2);
  for (const [url, options] of submit.mock.calls) {
    expect(url).toBe(`/api/pbos/onboarding/${slug}`);
    expect(options.method).toBe("POST");
  }
}, 10_000);
