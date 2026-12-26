// @vitest-environment node
import {getRedirectUrl, unstable_getResponseFromNextConfig} from "next/experimental/testing/server";
import {expect, it} from "vitest";
import nextConfig from "../../../next.config";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { resolveOnboardingRoleBinding } from "@/lib/onboarding/roleBinding";
import { getCapabilityCatalog } from "@/lib/platform/capabilityCatalog";

async function redirect(search: string) {
  const response = await unstable_getResponseFromNextConfig({
    nextConfig, url: "https://example.invalid/onboarding" + search,
  });
  expect(response.status).toBe(307);
  const target = new URL(getRedirectUrl(response)!);
  expect(target.origin).toBe("https://example.invalid");
  expect(target.pathname).toBe("/start");
  return target.searchParams;
}

it.each(PUBLIC_ONBOARDING_ROLES)("preserves %s on a legacy link without overriding a saved pathway", async role => {
  const slug = role === "other" ? "community-partner" : role;
  const params = await redirect("?first=1&role=" + slug);
  expect(params.get("first")).toBe("1");
  const requestedRole = params.get("role");
  expect(requestedRole).toBe(slug);
  expect(resolveOnboardingRoleBinding({requestedRole,profileRole:role})).toEqual({ok:true,role});
  expect(resolveOnboardingRoleBinding({requestedRole,profileRole:role === "family" ? "scholar" : "family"}).ok).toBe(false);
});

it("sends the old bare link to the same saved-path entry as Explore", async () => {
  const params = await redirect("");
  expect(params.has("role")).toBe(false);
  expect(resolveOnboardingRoleBinding({requestedRole:params.get("role"),profileRole:"mentor"})).toEqual({ok:true,role:"mentor"});
  const card = getCapabilityCatalog().find(group => group.id === "account")!.items.find(item => item.label === "Onboarding")!;
  expect(card.href).toBe("/start");
  expect(card.description).toContain("Check setup status");
  expect(card.description).toContain("approval");
});
