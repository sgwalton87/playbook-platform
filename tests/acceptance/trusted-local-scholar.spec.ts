import { assertScholarshipJourney } from "./helpers/assertScholarshipJourney";
import { mockPasswordRange } from "./helpers/passwordRange";
import { missionChecks } from "./helpers/missionReadback";
import { assertCareerExport } from "./helpers/assertCareerExport";
import { randomBytes, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { getOnboardingSteps } from "@/lib/onboarding/engine";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { USER_PATHWAYS } from "@/lib/auth/userPathways";
import { assertLocalSyntheticAuthTarget } from "./helpers/assertLocalSyntheticAuthTarget.mjs";
import { assertScholarActivation } from "./helpers/scholarActivationEvidence";
import { solveLocalCaptcha } from "./helpers/solveLocalCaptcha";

test.use({ trace: "off", video: "off", screenshot: "off" });

function required(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing ${key}`);
  return value;
}

async function captureConfirmation(email: string, db: URL, app: URL, kind: "signup" | "recovery" = "signup", exclude = ""): Promise<string> {
  const mail = new URL(required("PBOS_QA_MAIL_URL"));
  if (mail.href !== "http://127.0.0.1:54324/") throw new Error("Only the disposable Mailpit inbox is accepted");
  let confirmation = "";
  await expect.poll(async () => {
    const listing = await fetch(new URL("/api/v1/messages", mail), { redirect: "error" });
    if (!listing.ok) return false;
    const inbox = await listing.json() as { messages?: { ID: string; To?: { Address: string }[] }[] };
    const entry = inbox.messages?.find(item => item.To?.some(recipient => recipient.Address === email));
    if (!entry) return false;
    const detail = await fetch(new URL(`/api/v1/message/${encodeURIComponent(entry.ID)}`, mail), { redirect: "error" });
    if (!detail.ok) return false;
    const message = await detail.json() as { HTML?: string; Text?: string };
    const links = [message.Text, message.HTML].join(" ").match(/https?:[^\s"'<>]+/g) ?? [];
    for (const link of links) {
      const url = new URL(link.replaceAll("&amp;", "&").replace(/[),.]+$/, ""));
      if (url.origin !== db.origin || url.username || url.password || url.pathname !== "/auth/v1/verify" ||
          url.searchParams.get("type") !== kind || !url.searchParams.get("token")) continue;
      const redirect = url.searchParams.get("redirect_to");
      if (!redirect || new URL(redirect).origin !== app.origin) continue;
      if (url.href === exclude) continue;
      confirmation = url.href;
      return true;
    }
    return false;
  }, { timeout: 25000 }).toBe(true);
  return confirmation;
}

test("registered Scholar verifies locally and returns to the persisted Scholar profile", async ({ page, context, browser }) => {
  test.setTimeout(420_000);
  const evidenceFile = required("PBOS_QA_JOURNEY_FILE");
  const commit = required("PBOS_ACCEPTANCE_COMMIT");
  const attempt = required("PBOS_QA_ATTEMPT");
  const app = new URL(required("PLAYWRIGHT_BASE_URL"));
  const db = new URL(required("NEXT_PUBLIC_SUPABASE_URL"));
  const evidence: Record<string, { status: "PASS" | "FAIL" | "BLOCKED"; detail: string }> = {};
  const record = async (step: string, status: "PASS" | "FAIL" | "BLOCKED", detail: string) => {
    evidence[step] = { status, detail };
    await writeFile(evidenceFile, JSON.stringify({ commit, attempt, steps: evidence }));
  };
  const step = async (name: string, detail: string, work: () => Promise<void>) => {
    try {
      await work();
      await record(name, "PASS", detail);
    } catch (error) {
      const at = error instanceof Error ? error.stack?.match(/(?:missionReadback|assertM05RecordDraft|assertCareerExport|trusted-local-scholar.spec)\.ts:\d+/)?.[0] : undefined;
      await record(name, "FAIL", `Assertion failed in ${at ?? name}.`);
      throw new Error(`Trusted Scholar assertion failed at ${name}`);
    }
  };

  const expected = process.env.PBOS_QA_EXPECT_SCHOLAR_ACTIVATION ?? "pending";
  if (expected !== "pending" && expected !== "activated") throw new Error("Unknown activation expectation");
  if (expected === "activated") {
    required("PBOS_SCHOLAR_IDENTITY_APPROVAL_ID");
    required("PBOS_SCHOLAR_EXCHANGE_APPROVAL_ID");
  }
  assertLocalSyntheticAuthTarget();
  const admin = createClient(db.origin, required("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const captcha = url.protocol === "https:" && (url.hostname === "hcaptcha.com" || url.hostname.endsWith(".hcaptcha.com"));
    return url.origin === app.origin || url.origin === db.origin || captcha ? route.continue() : route.abort();
  });
  const email = `pbos-scholar-${randomUUID()}@example.com`;
  const password = `${randomBytes(24).toString("base64url")}Aa1!`;
  let userId = "";
  const login = async (secret = password) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(secret);
    await solveLocalCaptcha(page);
    await page.getByRole("button", { name: "Log In", exact: true }).click();
  };

  const flagged = randomBytes(24).toString("base64url") + "Aa1!";
  await mockPasswordRange(page, flagged);
  await step("registration", "Screening rejected a simulated breach match. Browser signup returned a new unconfirmed identity and displayed check-email.", async () => {
    await page.goto("/login?mode=signup");
    const pathway = USER_PATHWAYS.find(item => item.role === "scholar")!;
    await page.getByRole("button").filter({ has: page.locator("strong").getByText(pathway.label, { exact: true }) }).click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(flagged);
    await solveLocalCaptcha(page);
    await page.getByRole("button", { name: "Create Account", exact: true }).click();
    await expect(page.getByText(/This password appeared in a data breach/)).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill(password);
    const pending = page.waitForResponse(response => new URL(response.url()).origin === db.origin &&
      new URL(response.url()).pathname === "/auth/v1/signup" && response.request().method() === "POST");
    await page.getByRole("button", { name: "Create Account", exact: true }).click();
    const response = await pending;
    expect(response.ok()).toBe(true);
    const result = await response.json();
    const user = result.user ?? result;
    expect(user.id).toBeTruthy();
    expect(user.email_confirmed_at).toBeFalsy();
    userId = user.id;
    await expect(page).toHaveURL(/\/check-email/);
  });
  await step("verification", "The same recipient's local Mailpit link verified the account and bound the Scholar role.", async () => {
    const confirmation = await captureConfirmation(email, db, app);
    await page.goto(confirmation, { waitUntil: "domcontentloaded" });
    await page.waitForURL(url => url.origin === app.origin && url.pathname === "/start");
    const { data, error } = await admin.auth.admin.getUserById(userId);
    expect(error).toBeNull();
    expect(data.user?.email_confirmed_at).toBeTruthy();
    const profile = await admin.from("profiles").select("role,profile_mode").eq("id", userId).single();
    expect(profile.error).toBeNull();
    expect(profile.data).toEqual({ role: "scholar", profile_mode: "scholar" });
  });
  await step("login", "Password login entered onboarding after discarding the verification browser session.", async () => {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await context.clearCookies();
    await login();
    await expect(page).toHaveURL(/\/start/);
  });
  let completionStatus = 0;
  let completion: { activationState?: string } = {};
  const checkActivation = async () => {
    const scholar = await admin.from("scholar_profiles").select("id,role,onboarding_status").eq("id", userId).single();
    const projection = await admin.from("scholar_dashboard_projections")
      .select("scholar_id,scholar_record_id,goal_id,section_ids,exchange_approval_id,provenance,idempotency_key")
      .eq("scholar_id", userId).single();
    if (scholar.error || projection.error) throw new Error("Missing persisted Scholar evidence");
    assertScholarActivation(userId, required("PBOS_SCHOLAR_IDENTITY_APPROVAL_ID"),
      required("PBOS_SCHOLAR_EXCHANGE_APPROVAL_ID"), completionStatus, completion, scholar.data, projection.data);
  };
  await step("onboarding", "The real completion endpoint wrote the Scholar profile and its completion timestamp.", async () => {
    await page.getByLabel("First name", { exact: true }).fill("Journey");
    await page.getByLabel("Last name", { exact: true }).fill("Example");
    const count = getOnboardingSteps("scholar").length;
    for (let index = 1; index < count; index++) {
      await page.getByRole("button", { name: "Skip for now", exact: true }).click();
    }
    await page.getByRole("checkbox", { name: /I have read and agree/i }).check();
    const pending = page.waitForResponse(response => new URL(response.url()).pathname === "/api/pbos/onboarding/scholar" &&
      response.request().method() === "POST");
    await page.getByRole("button", { name: "Finish + Create Profile", exact: true }).click();
    const response = await pending;
    expect([200, 202]).toContain(response.status());
    completionStatus = response.status();
    completion = await response.json();
    const profile = await admin.from("profiles").select("role,onboarding_completed,onboarding_completed_at,onboarding_data")
      .eq("id", userId).single();
    expect(profile.error).toBeNull();
    expect(profile.data).toMatchObject({ role: "scholar", onboarding_completed: true,
      onboarding_data: { first_name: "Journey", last_name: "Example", community_safety_agreed: true } });
    expect(profile.data?.onboarding_completed_at).toBeTruthy();
  });
  if (expected === "activated") {
    await step("activation", "The completed Scholar response matched the owner, approvals and stored dashboard.", checkActivation);
  } else if (completionStatus === 202 && completion.activationState === "pending-pbos-activation") {
    await record("activation", "BLOCKED", "The app reported pending PBOS activation. No connector authority was supplied.");
  } else {
    await record("activation", "FAIL", "The disposable app returned an unexpected activation state without connector authority.");
  }
  await step("dashboard", "The Scholar dashboard rendered the ready record and displayed the persisted Scholar identity.", async () => {
    if (expected === "pending") {
      expect(completionStatus).toBe(202);
      expect(completion.activationState).toBe("pending-pbos-activation");
      const notice = page.getByRole("status").filter({ hasText: "Activation is pending." });
      await expect(notice).toHaveText("Your profile is saved. Activation is pending. Some tools may be unavailable.");
      await expect(page).toHaveURL(/\/start(?:\?|$)/);
      await page.getByRole("button", { name: "Open my workspace", exact: true }).click();
    }
    await expect(page).toHaveURL(new URL("/dashboard", app).href);
    const dashboard = page.getByTestId("scholar-dashboard-canon");
    await expect(dashboard).toHaveAttribute("data-record-state", "ready");
    await expect(dashboard.getByRole("heading", { name: "Welcome back, Journey." })).toBeVisible();
    await page.screenshot({ path: "artifacts/trusted-local-scholar/dashboard.png" });
  });
  await step("cross-role-denial", "All other role completion endpoints returned 403 and the Family OS denied navigation.", async () => {
    for (const role of Object.keys(PLAYBOOK_ROLES).filter(role => role !== "scholar")) {
      const endpoint = role === "other" ? "community-partner" : role;
      const denied = await page.request.post(`/api/pbos/onboarding/${endpoint}`, {
        data: { displayName: "Must not apply" },
      });
      expect(denied.status()).toBe(403);
    }
    await page.goto(PLAYBOOK_ROLES.family.osRoute);
    await expect(page).toHaveURL(new URL("/dashboard", app).href);
  });
  const firstName = page.getByLabel("First name", { exact: true });
  await step("profile-save", "Editing the private profile persisted through the save response and a reload.", async () => {
    await page.goto("/profile");
    await expect(firstName).toHaveValue("Journey");
    await firstName.fill("Returned");
    await page.getByRole("button", { name: "Save & verify now", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved and verified." })).toBeVisible();
    await page.reload();
    await expect(firstName).toHaveValue("Returned");
  });
  await step("logout", "Sign out ended dashboard access and redirected the browser to login.", async () => {
    await page.getByRole("button", { name: "Sign out", exact: true }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
  await step("return-login", "The same verified account logged in again and landed directly in Scholar OS.", async () => {
    await login();
    await expect(page).toHaveURL(new URL("/dashboard", app).href);
  });
  await step("persistence", "The edited first name persisted in the UI and the same database profile after return login.", async () => {
    if (expected === "activated") await checkActivation();
    await page.goto("/profile");
    await expect(firstName).toHaveValue("Returned");
    const saved = await admin.from("profiles").select("role,onboarding_completed,onboarding_data").eq("id", userId).single();
    expect(saved.error).toBeNull();
    expect(saved.data).toMatchObject({ role: "scholar", onboarding_completed: true,
      onboarding_data: { first_name: "Returned" } });
  });
  await step("career-export", "The signed-in Scholar exported only the selected career goal and undid the choice.", () => assertCareerExport(page));
  await step("scholarships", "Signed-in mobile and desktop catalog, date gating, search and workspace ID.", () => assertScholarshipJourney(page,userId));
  const checks=missionChecks(page,userId);
  const failures:string[]=[];
  for (const [key,detail,check] of [
    ["record-setup","Disposable Scholar Record and distinct achievements.",checks.seed],
    ["record-draft","Suggestion decisions and reload preserved the saved Record.",checks.draft],
    ["record-save","Confirmed suggestion, replay, stale rejection, recovery and durable readback.",checks.save],
  ] as const) {
    try { await step(key,detail,check); } catch { failures.push(key); }
  }
  const requestRecovery = async () => {
    await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
    await context.clearCookies();
    await page.goto("/reset-password");
    await page.getByLabel("Email",{exact:true}).fill(email);
    await solveLocalCaptcha(page,"recovery");
    const response=page.waitForResponse(r=>r.url().startsWith(db.origin+"/auth/v1/recover") && r.request().method()==="POST");
    await page.getByRole("button",{name:"Send reset link"}).click();
    expect((await response).ok()).toBe(true);
    await expect(page.getByText(/If an account matches that email/)).toBeVisible();
  };
  // Only assert a boolean so a failure cannot print recovery credentials.
  const cleanRecoveryAddress = (url: string) => url === new URL("/reset-password", app).href;
  let unused = "";
  await step("recovery-mail","Local recovery received by the fictional account in Mailpit.",async ()=>{
    await requestRecovery();
    unused = await captureConfirmation(email, db, app, "recovery");
  });
  await step("recovery-expiry", "Unused link expired at the provider. No password form or dashboard access.", async () => {
    // Only the disposable runner sets the email OTP lifetime to 60 seconds.
    await new Promise(resolve => setTimeout(resolve, 65_000));
    const verification = page.waitForResponse(response => response.url() === unused);
    await page.goto(unused);
    const redirect = new URL((await verification).headers().location);
    expect(redirect.origin).toBe(app.origin);
    expect(redirect.searchParams.get("error_code") ??
      new URLSearchParams(redirect.hash.slice(1)).get("error_code")).toBe("otp_expired");
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    expect(cleanRecoveryAddress(page.url())).toBe(true);
    await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
  let otherLink = "";
  await step("recovery-other-browser", "A separate browser without the verifier showed retry instructions, denied access and did not resend.", async () => {
    await requestRecovery();
    otherLink = await captureConfirmation(email, db, app, "recovery", unused);
    const other = await browser.newContext({ baseURL: app.origin, serviceWorkers: "block" });
    try {
      let resends = 0;
      await other.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin === db.origin && url.pathname === "/auth/v1/recover") {
          resends++;
          return route.abort();
        }
        const captcha = url.protocol === "https:" && (url.hostname === "hcaptcha.com" || url.hostname.endsWith(".hcaptcha.com"));
        return url.origin === app.origin || url.origin === db.origin || captcha ? route.continue() : route.abort();
      });
      const tab = await other.newPage();
      await tab.goto(otherLink, { waitUntil: "domcontentloaded" });
      await expect(tab.getByText(/Request a fresh link here/)).toBeVisible();
      expect(cleanRecoveryAddress(tab.url())).toBe(true);
      await expect(tab.getByLabel("New password", { exact: true })).toHaveCount(0);
      await expect(tab.getByRole("button", { name: "Send reset link" })).toBeDisabled();
      await tab.goto("/dashboard");
      await expect(tab).toHaveURL(/\/login/);
      expect(resends).toBe(0);
    } finally {
      await other.close();
    }
  });
  // Respect the disposable provider's resend interval. Use a fresh link for the positive control.
  await new Promise(resolve => setTimeout(resolve, 65_000));
  await step("recovery-update","Disposable recovery link updated the password, replay denied and new login succeeded.",async ()=>{
    await requestRecovery();
    const link = await captureConfirmation(email, db, app, "recovery", otherLink);
    expect(link === unused).toBe(false);
    await page.goto(link);
    const updated=randomBytes(24).toString("base64url")+"Aa1!";
    await page.getByLabel("New password",{exact:true}).fill(flagged);
    expect(cleanRecoveryAddress(page.url())).toBe(true);
    await page.getByLabel("Confirm new password",{exact:true}).fill(flagged);
    await page.getByRole("button",{name:"Update password"}).click();
    await expect(page.getByText(/This password appeared in a data breach/)).toBeVisible();
    await page.getByLabel("New password",{exact:true}).fill(updated);
    await page.getByLabel("Confirm new password",{exact:true}).fill(updated);
    await page.getByRole("button",{name:"Update password"}).click();
    await expect(page.getByText("Password updated",{exact:true})).toBeVisible();
    await page.goto(link);
    await expect(page.getByLabel("Email",{exact:true})).toBeVisible();
    expect(cleanRecoveryAddress(page.url())).toBe(true);
    await expect(page.getByLabel("New password",{exact:true})).toHaveCount(0);
    await login(updated);
    await expect(page).toHaveURL(new URL("/dashboard",app).href);
  });
  await step("auth-privacy", "Auth pages suppress referrers, deny framing and disable MIME sniffing.", async () => {
    for (const path of ["/reset-password", "/auth/callback", "/check-email", "/login"]) {
      const response = await context.request.get(new URL(path, app).href, { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      const headers = response.headers();
      expect(headers["referrer-policy"]).toBe("no-referrer");
      expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["x-content-type-options"]).toBe("nosniff");
    }
  });
  await step("session-timeout", "Idle warning, extension, expiry and denial after dashboard reload passed.", async () => {
    await page.clock.install();
    await page.reload();
    await expect(page.getByRole("button", { name: "Sign out", exact: true }).filter({ visible: true }).first()).toBeVisible();
    const warning = page.getByRole("alertdialog", { name: "Are you still there?" });
    const extend = page.getByRole("button", { name: "Stay signed in" });
    await page.clock.fastForward(241_000);
    await expect(warning).toBeVisible();
    await expect(extend).toBeFocused();
    await extend.click();
    await expect(warning).toBeHidden();
    await page.clock.fastForward(241_000);
    await expect(warning).toBeVisible();
    await page.clock.fastForward(61_000);
    await expect(page).toHaveURL(new URL("/login?reason=session-timeout", app).href);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    expect((await context.cookies()).some(cookie => cookie.name.startsWith("sb-"))).toBe(false);
  });
  expect(failures).toEqual([]);
  expect(evidence.activation?.status).toBe(expected === "activated" ? "PASS" : "BLOCKED");
});
