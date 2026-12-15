// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as discover, PATCH as decide } from "@/app/api/pbos/opportunities/route";
import { POST as create, PATCH as update } from "@/app/api/application-workspaces/route";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: auth }));
const authority = vi.hoisted(() => vi.fn(async () => "scholar"));
vi.mock("@/lib/auth/learner-authority", () => ({ requireLearnerAuthority: authority }));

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

it("denies guidance writes before contacting PBOS when learner authority is missing", async () => {
  auth.mockResolvedValue({user:{id:"fixture"},supabase:{}});
  authority.mockRejectedValue(new Error("private database detail"));
  const response = await discover();
  expect(response.status).toBe(403);
  expect(await response.text()).not.toContain("private database detail");
});

it.each(["scholar", "transition-youth", "scholar-athlete"])("checks production guidance scope before delivery for %s", async role => {
  vi.stubEnv("VERCEL_ENV","production");
  vi.stubEnv("PBOS_API_URL","");
  const rpc = vi.fn();
  auth.mockResolvedValue({user:{id:"fixture"},supabase:{rpc}});
  authority.mockResolvedValue(role);
  const expected = role === "scholar-athlete" ? 503 : 403;
  expect((await discover()).status).toBe(expected);
  expect((await decide(new NextRequest("https://example.org",{method:"PATCH",body:JSON.stringify({decision:"SAVED"})}))).status).toBe(expected);
  expect(rpc).not.toHaveBeenCalled();
});
