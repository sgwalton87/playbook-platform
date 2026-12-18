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
  ["P0039", "private prerequisite details", 400, "Complete the prerequisite lessons"],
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

it.each([
  ["save-work", "submit_learning_module_work"],
  ["complete", "complete_learning_module"],
])("explains the budget prerequisite on %s without returning diagnostics", async (action, command) => {
  const rpc = vi.fn().mockResolvedValue({ error: { code: "P0039", message: "internal details" } });
  login.mockResolvedValueOnce({ user: { id: "learner" }, supabase: { rpc } });
  const slug = "money-in-the-game";
  const response = await save(new NextRequest("https://example.invalid/api/learning/courses/" + slug, {
    method: "POST", body: JSON.stringify({ action, moduleKey: "budget" }),
  }), { params: Promise.resolve({ slug }) });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith(command, expect.objectContaining({
    requested_course_slug: slug, requested_module_key: "budget",
  }));
  expect(response.status).toBe(400);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({
    error: "Complete Money 101 for Athletes first, then return to Build Your First Budget and try again.",
  });
});

it.each([
  { action: "draft", moduleKey: "first" },
  { action: null, moduleKey: "first" },
  { moduleKey: ["first"] },
  { moduleKey: "first", reflection: { text: "Never coerce a draft object to completion text." } },
  null,
])("does not issue completion or rewards from an invalid request", async (body) => {
  const rpc = vi.fn();
  login.mockResolvedValueOnce({ user: { id: "learner" }, supabase: { rpc } });
  const response = await save(new NextRequest("https://example.invalid/api/learning/courses/test", {
    method: "POST", body: JSON.stringify(body),
  }), context);
  expect(response.status).toBe(400);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(rpc).not.toHaveBeenCalled();
});
