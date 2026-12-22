// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { screenNewPassword } from "@/lib/auth/screenNewPassword";

const sample = "Example-only-🦋";
const digest = createHash("sha1").update(sample).digest("hex").toUpperCase();
afterEach(() => vi.unstubAllGlobals());

it("sends only a five-character prefix and rejects a positive match", async () => {
  const request = vi.fn().mockResolvedValue(new Response(digest.slice(5) + ":3"));
  vi.stubGlobal("fetch", request);
  expect(await screenNewPassword(sample)).toMatch(/data breach/);
  expect(request).toHaveBeenCalledWith("https://api.pwnedpasswords.com/range/" + digest.slice(0, 5), {
    headers: { "Add-Padding": "true" }, credentials: "omit", cache: "no-store",
    redirect: "error", referrerPolicy: "no-referrer", signal: expect.any(AbortSignal),
  });
});
it("ignores padding and allows an unmatched password", async () => {
  vi.stubGlobal("fetch", async () => new Response("F".repeat(35) + ":5\r\n" + digest.slice(5) + ":0"));
  expect(await screenNewPassword(sample)).toBeNull();
});
it.each(["", "invalid", "A".repeat(35) + ":0"])("blocks unusable responses %s", async body => {
  vi.stubGlobal("fetch", async () => new Response(body));
  expect(await screenNewPassword(sample)).toMatch(/try again/);
});
it("blocks non-success responses and connection failures", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("busy", {status: 503})).mockRejectedValueOnce(new Error()));
  expect(await screenNewPassword(sample)).toMatch(/try again/);
  expect(await screenNewPassword(sample)).toMatch(/try again/);
});
