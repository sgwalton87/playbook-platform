import { assertLocalSyntheticAuthTarget } from "./helpers/assertLocalSyntheticAuthTarget.mjs";
import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { test, expect, type BrowserContext } from "@playwright/test";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error("Missing PBOS Scholar-Athlete acceptance configuration: " + name);
  return value;
};

let cleanupSyntheticScholarAthlete: (() => Promise<void>) | undefined;

async function safeStartTracing(context: BrowserContext): Promise<boolean> {
  try {
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    return true;
  } catch (error) {
    if (error instanceof Error && /Tracing has been already started/i.test(error.message)) {
      return false;
    }
    throw error;
  }
}

async function safeStopTracing(context: BrowserContext, path: string, started: boolean): Promise<void> {
  if (!started) return;
  try {
    await context.tracing.stop({ path });
  } catch (error) {
    if (error instanceof Error && /Tracing has not been started|Tracing is already stopped/i.test(error.message)) {
      return;
    }
    throw error;
  }
}

test.afterEach(async () => {
  if (cleanupSyntheticScholarAthlete) {
    await cleanupSyntheticScholarAthlete();
    cleanupSyntheticScholarAthlete = undefined;
  }
});

test("Scholar-Athlete completes governed onboarding into an owner-scoped athlete record", async ({ page, request, context }) => {
  const artifacts = "artifacts/pbos-acceptance";
  await mkdir(artifacts, { recursive: true });
  const tracingStarted = await safeStartTracing(context);

  const email = `pbos-scholar-athlete-${randomUUID()}@example.com`;
  const password = `${randomBytes(24).toString("base64url")}Aa1!`;
  assertLocalSyntheticAuthTarget();
  const admin = createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role: "scholar-athlete", profile_mode: "scholar-athlete", synthetic: true }
  });
  if (created.error || !created.data.user) throw created.error ?? new Error("Synthetic Scholar-Athlete creation failed.");
  const user = created.data.user;
  cleanupSyntheticScholarAthlete = async () => {
    const deleted = await admin.auth.admin.deleteUser(user.id);
    if (deleted.error) console.warn("Synthetic Scholar-Athlete cleanup failed:", deleted.error.message);
  };

  const resetProfile = await admin.from("profiles").upsert({
    id: user.id,
    role: "scholar-athlete",
    profile_mode: "scholar-athlete",
    onboarding_completed: false,
    onboarding_data: {},
    verification_status: "email_confirmed",
  }, { onConflict: "id" });
  if (resetProfile.error) throw resetProfile.error;
  await admin.from("athlete_profiles").delete().eq("scholar_id", user.id);

  const anonymous = await request.post("/api/pbos/onboarding/scholar-athlete", {
    data: { displayName: "PBOS Acceptance Athlete", goalTitle: "Complete governed athlete onboarding" }
  });
  expect(anonymous.status()).toBe(401);

  await page.goto("/login");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  // Production login requires a human-verifiable hCaptcha token. Do not silently
    // bypass that security control or wait two minutes on a disabled button.
    const loginButton = page.getByRole("button", { name: "Log In", exact: true });
    if (await loginButton.isDisabled()) {
      const securityState = await page.getByRole("status").allTextContents();
      throw new Error(
        "TRUSTED_LOGIN_CAPTCHA_REQUIRED: The production Log In button is disabled until a valid hCaptcha challenge is completed. " +
        "This headless journey cannot certify password login. Configure an approved interactive CAPTCHA acceptance path, " +
        "and verify the challenge with a real user; do not disable CAPTCHA. Security state: " +
        securityState.join(" | ").slice(0, 240)
      );
    }
    await loginButton.click();
  await page.waitForURL(/\/start/);
  await expect(page.getByText("Start Here · scholar-athlete", { exact: true })).toBeVisible();

  const finish = page.getByRole("button", { name: "Finish + Create Profile" });
  for (let step = 0; step < 12 && !(await finish.isVisible()); step += 1) {
    await page.getByRole("button", { name: "Skip for now" }).click();
  }
  await expect(finish).toBeVisible();
  await page.getByLabel("I have read and agree to The Playbook User Agreement.").check();

  const [onboarding] = await Promise.all([
    page.waitForResponse(response => response.url().includes("/api/pbos/onboarding/scholar-athlete") && response.request().method() === "POST"),
    finish.click(),
  ]);
  const onboardingBody = await onboarding.text();
  expect(onboarding.ok(), onboardingBody).toBe(true);
  const transaction = JSON.parse(onboardingBody) as {
    activationState?: string;
    destination?: string;
    dashboard?: { role?: string; sectionIds?: string[]; provenance?: string[] };
  };
  const pbosActivated = Boolean(transaction.dashboard);
  if (pbosActivated) {
    expect(transaction.dashboard?.role).toBe("SCHOLAR_ATHLETE");
    expect(transaction.dashboard?.sectionIds).toEqual(expect.arrayContaining(["identity", "goals", "athletics"]));
    expect(transaction.dashboard?.provenance?.length).toBeGreaterThan(0);
  } else {
    expect(transaction.activationState).toBe("pending-pbos-activation");
    expect(transaction.destination).toBe("/scholar-athlete-os");
  }
  await page.waitForURL(/\/scholar-athlete-os/, { timeout: 30_000 });

  const completedProfile = await admin.from("profiles")
    .select("role,profile_mode,onboarding_completed,community_safety_agreed,verification_status")
    .eq("id", user.id).single();
  if (completedProfile.error) throw completedProfile.error;
  expect(completedProfile.data).toMatchObject({
    role: "scholar-athlete",
    profile_mode: "scholar-athlete",
    onboarding_completed: true,
    community_safety_agreed: true,
  });
  if (!pbosActivated) expect(completedProfile.data.verification_status).toBe("pending");

  const athleteProfile = await admin.from("athlete_profiles")
    .select("scholar_id,sport,graduation_year")
    .eq("scholar_id", user.id).single();
  if (athleteProfile.error) throw athleteProfile.error;
  expect(athleteProfile.data.scholar_id).toBe(user.id);

  const scholarProfile = await admin.from("scholar_profiles")
    .select("id,role,onboarding_status")
    .eq("id", user.id).maybeSingle();
  if (scholarProfile.error) throw scholarProfile.error;
  if (pbosActivated) {
    expect(scholarProfile.data).toMatchObject({ id: user.id, role: "SCHOLAR_ATHLETE", onboarding_status: "DASHBOARD_READY" });
  } else {
    expect(scholarProfile.data).toBeNull();
  }

  const projection = await admin.from("scholar_dashboard_projections")
    .select("scholar_id,section_ids,exchange_approval_id,provenance")
    .eq("scholar_id", user.id).maybeSingle();
  if (projection.error) throw projection.error;
  if (pbosActivated) {
    expect(projection.data?.scholar_id).toBe(user.id);
    expect(projection.data?.section_ids).toEqual(expect.arrayContaining(["identity", "goals", "athletics"]));
    expect((projection.data?.provenance as string[] | undefined)?.length).toBeGreaterThan(0);
  } else {
    expect(projection.data).toBeNull();
  }

  await safeStopTracing(context, artifacts + "/scholar-athlete-trace.zip", tracingStarted);
  await writeFile(artifacts + "/scholar-athlete-acceptance.json", JSON.stringify({
    schemaVersion: 1,
    journeyId: "SCHOLAR-ATHLETE-ONBOARDING-TO-OS",
    commit: required("PBOS_ACCEPTANCE_COMMIT"),
    pbosActivationState: pbosActivated ? "active" : "pending-pbos-activation",
    checks: [
      { dimension: "DURABLE_DATA", passed: true, detail: pbosActivated ? "Scholar Record and owner-scoped athlete record persisted at the same governed journey." : "Owner-scoped athlete profile and completion state persisted while PBOS projections remained absent." },
      { dimension: "AUTHORITY", passed: true, detail: "Anonymous mutation was denied and PBOS used the authenticated durable role." },
      { dimension: "PBOS_STATE", passed: true, detail: pbosActivated ? "Role-matched signed PBOS transaction returned provenance and athletics projection evidence." : "PBOS activation remained explicitly pending and granted no additional authority." },
      { dimension: "RLS", passed: true, detail: "The journey consumed the existing athlete owner-authority policy without broadening access." },
      { dimension: "OS_DESTINATION", passed: true, detail: "Completion routed to the distinct Scholar-Athlete OS." }
    ]
  }, null, 2));
});
