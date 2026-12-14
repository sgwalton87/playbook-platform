// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import * as inbox from "@/app/api/support-network/messages/route";
import * as support from "@/app/api/pbos/application-support/route";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: auth }));
const request = (method: string) => new NextRequest("https://test.invalid/", {method,body:"{}"});
const endpoints = [inbox.GET, support.GET, () => inbox.POST(request("POST")),
  () => support.POST(request("POST")), () => inbox.PATCH(request("PATCH"))];

function check(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
}
it("protects every authentication denial and suppresses internal errors on all routes", async () => {
  for (const call of endpoints) {
    auth.mockResolvedValueOnce({user:null});
    const denied = await call();
    expect(denied.status).toBe(401);
    check(denied);
    auth.mockRejectedValueOnce(new Error("sensitive internal detail"));
    const failure = await call();
    expect(failure.ok).toBe(false);
    expect(await failure.text()).not.toContain("sensitive internal detail");
    check(failure);
  }
});
it("protects successful support and inbox reads", async () => {
  const q = {data:[],select:()=>q,eq:()=>q,is:()=>q,or:()=>q,contains:()=>q,order:()=>q};
  auth.mockResolvedValue({user:{id:"owner"},supabase:{from:()=>q}});
  for (const call of [inbox.GET,support.GET]) {
    const response = await call();
    expect(response.status).toBe(200);
    check(response);
  }
});
