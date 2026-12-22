// @vitest-environment node
import { expect, it } from "vitest";
import "next/dist/server/node-environment";
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import nextConfig from "../../../next.config";

async function headersFor(path: string) {
  const response = await unstable_getResponseFromNextConfig({
    url: "https://playbook.example" + path,
    nextConfig,
  });
  return response.headers;
}

it.each(["/founder", "/founder/qa", "/studio", "/studio/release", "/admin", "/admin?area=reports", "/admin/verification", "/admin/morning-review",
  "/reset-password", "/auth/callback", "/check-email", "/login"])("protects the page at %s", async path => {
  const headers = await headersFor(path);
  expect(headers.get("referrer-policy")).toBe("no-referrer");
  expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(headers.get("x-frame-options")).toBe("DENY");
  expect(headers.get("x-content-type-options")).toBe("nosniff");
  if (["/admin", "/studio", "/founder"].some(prefix => path.startsWith(prefix))) expect(headers.get("cache-control")).toBe("private, no-store");
});

it.each(["/api/admin/verification", "/api/admin/verification/brand-evidence/file"])(
  "prevents shared storage without adding page framing rules to %s", async path => {
    const headers = await headersFor(path);
    expect(headers.get("cache-control")).toBe("private, no-store");
    expect(headers.has("x-frame-options")).toBe(false);
  }
);

it.each(["/administrator", "/api/administration", "/"])("leaves unrelated paths alone at %s", async path => {
  const headers = await headersFor(path);
  expect(headers.has("cache-control")).toBe(false);
  expect(headers.has("x-frame-options")).toBe(false);
});
