// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as discover, PATCH as decide } from "@/app/api/pbos/opportunities/route";
import { POST as create, PATCH as update } from "@/app/api/application-workspaces/route";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: auth }));
vi.mock("@/lib/auth/learner-authority", () => ({ requireLearnerAuthority: async () => "scholar" }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("checks authentication before returning a safe outage response with no writes", async () => {
  vi.stubEnv("PBOS_API_URL", "");
  const from = vi.fn(), rpc = vi.fn();
  const request = () => new NextRequest("https://example.org", {method:"PATCH",body:JSON.stringify({decision:"SAVED"})});
  for (const action of [discover, () => decide(request()), () => create(request()), () => update(request())]) {
    auth.mockResolvedValueOnce({user:null,supabase:{from,rpc}});
    expect((await action()).status).toBe(401);
    auth.mockResolvedValueOnce({user:{id:"fixture"},supabase:{from,rpc}});
    const response = await action();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("PBOS_");
  }
  expect(from).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
