// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET as catalog } from "@/app/api/learning/courses/route";
import { GET as course, POST as save } from "@/app/api/learning/courses/[slug]/route";

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: login }));

const context = { params: Promise.resolve({ slug: "test" }) };
const request = () => new NextRequest("https://example.invalid/api/learning/courses/test", {
  method:"POST", body: JSON.stringify({moduleKey:"first", reflection:"private"}),
});

it.each([["catalog", catalog], ["detail", () => course(request(), context)], ["save", () => save(request(), context)]] as const)(
  "keeps %s private and withholds provider diagnostics", async (_, run) => {
    login.mockResolvedValueOnce({user:null});
    const denied = await run();
    expect(denied.status).toBe(401);
    expect(denied.headers.get("cache-control")).toBe("private, no-store");
    login.mockRejectedValueOnce(new Error("private: internal credentials or profile information"));
    const failed = await run();
    expect(failed.status).toBe(400);
    expect(failed.headers.get("cache-control")).toBe("private, no-store");
    expect(await failed.text()).not.toContain("internal credentials");
  },
);

it.each([
  ["42501", "internal profile information", 403, "learner account"],
  ["P0002", "missing private row", 404, "unavailable"],
  ["22023", "A meaningful reflection of at least 20 characters is required.", 400, "20 characters"],
  ["22023", "Pass the knowledge checkpoint before completing this module.", 400, "checkpoint"],
  ["XX000", "private.staff internal failure", 400, "could not be saved"],
] as const)("returns learner-safe feedback for %s", async (code,message,status,feedback) => {
  login.mockResolvedValueOnce({user:{id:"owner"},supabase:{rpc:async()=>({error:{code,message}})}});
  const response = await save(request(), context);
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const body=await response.text();
  expect(body).toContain(feedback);
  expect(body).not.toContain(message);
});
