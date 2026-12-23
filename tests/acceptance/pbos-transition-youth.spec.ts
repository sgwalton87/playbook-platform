import { getOnboardingSteps } from "@/lib/onboarding/engine";
import { getRoleOnboardingCompletionContract } from "@/lib/onboarding/completionRegistry";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { solveLocalCaptcha } from "./helpers/solveLocalCaptcha";
import { assertLocalSyntheticAuthTarget } from "./helpers/assertLocalSyntheticAuthTarget.mjs";
import { createClient } from "@supabase/supabase-js";
import { mkdir, writeFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error("Missing PBOS Transition-Aged Youth acceptance configuration: " + name);
  return value;
};

test.use({ trace: "off", screenshot: "off", video: "off" });

test("Transition-Aged Youth completes a self-owned governed Scholar Record journey", async ({ page, request }, testInfo) => {
  const artifacts = testInfo.outputPath("pbos-acceptance");
  await mkdir(artifacts, { recursive: true });

  const fixtureEmail = required("PBOS_ACCEPTANCE_TAY_EMAIL");
  if (!/^[a-z0-9._+-]+@example[.](test|invalid|com|org|net)$/i.test(fixtureEmail)) {
    throw new Error("Use a reserved example domain for the disposable youth fixture.");
  }
  // Separate browser projects and retries must never reuse an account.
  const email = fixtureEmail.replace(/^[^@]+/, "tay-" + crypto.randomUUID());
  const password = required("PBOS_ACCEPTANCE_TAY_PASSWORD");
  assertLocalSyntheticAuthTarget();
  const admin = createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const role = "transition-youth";
  const { endpoint, destination } = getRoleOnboardingCompletionContract(role);
  expect(destination).toBe("/transition-youth-os");
  expect(endpoint).toBe("/api/pbos/onboarding/transition-youth");
  const created = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { role, profile_mode: role, synthetic: true },
  });
  if (created.error || !created.data.user) throw new Error("A fresh disposable youth fixture is required.");
  const user = created.data.user;

  const initialProfile = await admin.from("profiles").upsert({
    id: user.id,
    role: "transition-youth",
    profile_mode: "transition-youth",
    onboarding_completed: false,
    onboarding_data: {},
    verification_status: "email_confirmed",
  }, { onConflict: "id" });
  if (initialProfile.error) throw initialProfile.error;

  const anonymous = await request.post(endpoint, {
    data: { displayName: "PBOS Acceptance TAY", goalTitle: "Build my next-step plan" },
  });
  expect(anonymous.status()).toBe(401);

  await page.goto("/login");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await solveLocalCaptcha(page);
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await page.waitForURL(url => url.pathname === "/start");
  await expect(page.getByText(`Start Here · ${PLAYBOOK_ROLES[role].osLabel}`, { exact: true })).toBeVisible();

  const finish = page.getByRole("button", { name: "Finish + Create Profile" });
  for (let step = 1; step < getOnboardingSteps(role).length; step += 1) {
    await page.getByRole("button", { name: "Skip for now" }).click();
  }
  await expect(finish).toBeVisible();
  await page.getByRole("checkbox", { name: /I have read and agree/i }).check();

  const expectedURL = new URL(endpoint, page.url()).href;
  const [onboarding] = await Promise.all([
    page.waitForResponse(response => response.url() === expectedURL && response.request().method() === "POST"),
    finish.click(),
  ]);
  expect(onboarding.status(), "Pending activation cannot certify a governed dashboard").toBe(200);
  const transaction = await onboarding.json() as { dashboard?: { role?: string; sectionIds?: string[]; provenance?: string[] } };
  expect(transaction.dashboard?.role).toBe("TRANSITION_YOUTH");
  expect(transaction.dashboard?.sectionIds).toEqual(expect.arrayContaining(["identity", "goals", "support"]));
  expect(transaction.dashboard?.provenance?.length).toBeGreaterThan(0);
  await expect(page).toHaveURL(new URL(destination, page.url()).href, { timeout: 30_000 });

  const completedProfile = await admin.from("profiles")
    .select("role,profile_mode,onboarding_completed,community_safety_agreed")
    .eq("id", user.id).single();
  if (completedProfile.error) throw completedProfile.error;
  expect(completedProfile.data).toMatchObject({
    role: "transition-youth",
    profile_mode: "transition-youth",
    onboarding_completed: true,
    community_safety_agreed: true,
  });

  const scholarProfile = await admin.from("scholar_profiles")
    .select("id,role,onboarding_status")
    .eq("id", user.id).single();
  if (scholarProfile.error) throw scholarProfile.error;
  expect(scholarProfile.data).toMatchObject({
    id: user.id,
    role: "TRANSITION_YOUTH",
    onboarding_status: "DASHBOARD_READY",
  });

  const projection = await admin.from("scholar_dashboard_projections")
    .select("scholar_id,section_ids,exchange_approval_id,provenance")
    .eq("scholar_id", user.id).maybeSingle();
  if (projection.error) throw projection.error;
  expect(projection.data?.exchange_approval_id).toBeTruthy();
  expect(projection.data?.scholar_id).toBe(user.id);
  expect(projection.data?.section_ids).toEqual(expect.arrayContaining(["identity", "goals", "support"]));
  expect((projection.data?.provenance as string[] | undefined)?.length).toBeGreaterThan(0);

  for (const table of ["support_relationships", "support_invitations"]) {
    const linked = await admin.from(table)
      .select("id", { count: "exact", head: true })
      .eq("scholar_id", user.id);
    if (linked.error) throw new Error("Could not verify " + table);
    expect(linked.count, table).toBe(0);
  }

  await writeFile(artifacts + "/transition-youth-acceptance.json", JSON.stringify({
    schemaVersion: 1,
    project: testInfo.project.name,
    retry: testInfo.retry,
    journeyId: "TRANSITION-YOUTH-ONBOARDING-TO-OS",
    commit: required("PBOS_ACCEPTANCE_COMMIT"),
    checks: [
      { dimension: "CANONICAL_RECORD", passed: true, detail: "Transition-Aged Youth persisted through the owner-scoped Scholar Record rather than a parallel learner record." },
      { dimension: "AUTHORITY", passed: true, detail: "Anonymous mutation was denied and PBOS required a role-matched TRANSITION_YOUTH identity." },
      { dimension: "PBOS_INTEGRATION", passed: true, detail: "Role-specific signed PBOS approvals produced provenance-bearing support projection evidence." },
      { dimension: "LEAST_PRIVILEGE", passed: true, detail: "The synthetic learner had no support relationships or support invitations after completion." },
      { dimension: "OS_DESTINATION", passed: true, detail: "Completion routed to the distinct Transition-Aged Youth OS." }
    ]
  }, null, 2));
});
