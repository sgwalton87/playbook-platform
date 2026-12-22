import { mockPasswordRange } from "./helpers/passwordRange";
import { assertLocalSyntheticAuthTarget } from "./helpers/assertLocalSyntheticAuthTarget.mjs";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { solveLocalCaptcha } from "./helpers/solveLocalCaptcha";

test("synthetic profile data survives edit and reload", async ({ page }) => {
  const need = (key: string) => { const val = process.env[key]; if (!val) throw new Error(`Missing ${key}`); return val; };
  const target = new URL(need("PLAYWRIGHT_BASE_URL"));
  if (!(target.hostname === "localhost" || target.hostname === "127.0.0.1" || target.hostname.endsWith("-preview.vercel.app"))) {
    throw new Error("Run only against an isolated preview environment");
  }
  if (need("PBOS_ALLOW_SYNTHETIC_AUTH_WRITE") !== "YES") throw new Error("Explicit QA account creation approval required");
  const supabaseUrl = new URL(need("NEXT_PUBLIC_SUPABASE_URL"));
  if (supabaseUrl.hostname === "oexgxnybeixwadgtdtzp.supabase.co") {
    throw new Error("Production Supabase project is forbidden for this synthetic test");
  }
  assertLocalSyntheticAuthTarget();
  const admin = createClient(supabaseUrl.toString(), need("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const email = `pbos-recovery-${randomUUID()}@example.com`;
  const password = `${randomBytes(24).toString("base64url")}Aa1!`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true,
    user_metadata: { role: "scholar-athlete", profile_mode: "scholar-athlete", synthetic: true } });
  if (created.error || !created.data.user) throw created.error ?? new Error("Account creation failed");
  const id = created.data.user.id;
  try {
    const seed = await admin.from("profiles").upsert({ id, role: "scholar-athlete", profile_mode: "scholar-athlete",
      onboarding_completed: true, verification_status: "email_confirmed",
      first_name: "Historical", last_name: "Profile", school: "Old Academy",
      onboarding_data: { full_name: "Recovery Scholar", school: "Recovery Academy",
        primary_sport: "Basketball", current_team: "Recovery Club",
        activities: [{ activity: "Service learning", category: "Service", hours: "15", supervisor: "Advisor", description: "Community tutoring" }], top_schools: ["Princeton"] } }, { onConflict: "id" });
    if (seed.error) throw seed.error;
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await solveLocalCaptcha(page);
    await page.getByRole("button", { name: "Log In", exact: true }).click();
    await page.waitForURL(url => url.pathname !== "/login", { timeout: 15000 });
    await page.goto("/profile");
    await expect(page).toHaveURL(url => url.pathname === "/profile");
    await expect(page.getByRole("heading", { name: "Map your academic path." })).toBeVisible();
    const stalePage = await page.context().newPage();
    await stalePage.goto("/profile");
    await expect(stalePage.getByLabel("Current high school / institution", { exact: true })).toBeVisible();
    const school = page.getByLabel("Current high school / institution", { exact: true });
    await expect(school).toBeVisible();
    await school.fill("Recovery Institute");
    const firstCollege = page.getByLabel("1. College", { exact: true });
    await expect(firstCollege).toHaveValue("Princeton");
    await firstCollege.fill("Stanford University");
    await page.getByRole("button", { name: /save changes/i }).first().click();
    await page.waitForTimeout(400);
    const saveAlerts = (await page.getByRole("alert").allTextContents()).map(text => text.trim()).filter(Boolean);
    if (saveAlerts.length) throw new Error(`Profile save reported: ${saveAlerts.join(" | ")}`);
    await expect.poll(async () => {
      const row = await admin.from("profiles").select("school").eq("id", id).single();
      return row.data?.school;
    }).toBe("Recovery Institute");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Map your academic path." })).toBeVisible();
    await expect(page.getByLabel("Activity").first()).toHaveValue("Service learning");
    await expect(page.getByLabel("Mentor / Supervisor").first()).toHaveValue("Advisor");
    await expect(page.getByLabel("Description").first()).toHaveValue("Community tutoring");
    await expect(page.getByLabel("Current high school / institution", { exact: true })).toHaveValue("Recovery Institute");
    await expect(page.getByLabel("1. College", { exact: true })).toHaveValue("Stanford University");
    // The athlete and recruiting fields now live in their dedicated modern
    // module, but must share the exact same canonical onboarding snapshot.
    await page.goto("/profile/athlete");
    await expect(page.getByLabel("Primary sport", { exact: true })).toHaveValue("Basketball");
    await expect(page.getByLabel("Current team / club", { exact: true })).toHaveValue("Recovery Club");
    await page.getByLabel("Current team / club", { exact: true }).fill("Recovery Club Updated");
    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    await expect(page.getByText(/Saved and verified/)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Current team / club", { exact: true })).toHaveValue("Recovery Club Updated");
    await page.goto("/profile");
    await expect(page.getByLabel("Current high school / institution", { exact: true })).toHaveValue("Recovery Institute");
    await stalePage.getByLabel("Current high school / institution", { exact: true }).fill("Stale Academy");
    await stalePage.getByRole("button", { name: /save changes/i }).first().click();
    await expect(stalePage.getByText("Your profile was updated elsewhere. Reload to review those changes before saving.")).toBeVisible();
    const stillSaved = await admin.from("profiles").select("school,onboarding_data").eq("id", id).single();
    expect(stillSaved.error).toBeNull();
    expect(stillSaved.data?.school).toBe("Recovery Institute");
    expect(stillSaved.data?.onboarding_data).toMatchObject({ school: "Recovery Institute", top_schools: ["Stanford University"] });
    await stalePage.close();
    const check = await admin.from("profiles").select("onboarding_data").eq("id", id).single();
    expect(check.data?.onboarding_data).toMatchObject({ school: "Recovery Institute",
      activities: [{ activity: "Service learning", category: "Service", hours: "15", supervisor: "Advisor", description: "Community tutoring" }], top_schools: ["Stanford University"], primary_sport: "Basketball", current_team: "Recovery Club Updated" });
  } finally {
    const cleanup = await admin.auth.admin.deleteUser(id);
    if (cleanup.error) console.warn("Synthetic user cleanup needs operator follow-up");
  }
});

test("Family account sees Family onboarding and edits its own saved profile without losing other answers", async ({ page }) => {
  const need = (key: string) => { const value = process.env[key]; if (!value) throw Error(`Missing ${key}`); return value; };
  const base = new URL(need("PLAYWRIGHT_BASE_URL"));
  const db = new URL(need("NEXT_PUBLIC_SUPABASE_URL"));
  if (need("PBOS_ALLOW_SYNTHETIC_AUTH_WRITE") !== "YES" ||
      !["localhost", "127.0.0.1"].includes(base.hostname) ||
      db.hostname === "oexgxnybeixwadgtdtzp.supabase.co") {
    throw Error("Family synthetic test requires isolated local environment");
  }
  assertLocalSyntheticAuthTarget();
  const admin = createClient(db.toString(), need("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const email = `pbos-family-${randomUUID()}@example.com`;
  const password = `${randomBytes(24).toString("base64url")}Aa1!`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true,
    user_metadata: { role: "family", profile_mode: "family", synthetic: true } });
  if (created.error || !created.data.user) throw created.error || Error("No test user returned");
  const id = created.data.user.id;
  try {
    const seed = await admin.from("profiles").upsert({
      id, role: "family", profile_mode: "family", requested_role: "family",
      onboarding_completed: true, verification_status: "email_confirmed",
      first_name: "Test", last_name: "Parent",
      onboarding_data: {
        first_name: "Test", last_name: "Parent", full_name: "Test Parent",
        relationship_to_scholar: "Parent", dependent_name: "Existing Scholar",
        family_focus: ["Academic monitoring"], private_planning_note: "Keep unchanged"
      }
    }, { onConflict: "id" });
    if (seed.error) throw seed.error;
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await solveLocalCaptcha(page);
    await page.getByRole("button", { name: "Log In", exact: true }).click();
    await page.waitForURL(url => url.pathname !== "/login", { timeout: 15000 });

    await page.goto("/start?first=1&role=family");
    await expect(page.getByText("Create your Parent / Guardian profile.", { exact: true })).toBeVisible();
    await expect(page.getByText("Create your Scholar-Athlete profile.", { exact: true })).toHaveCount(0);

    await page.goto("/profile");
    await expect(page).toHaveURL(url => url.pathname === "/profile");
    await expect(page.getByRole("heading", { name: "Family OS · My Profile", exact: true })).toBeVisible();
    await expect(page.getByLabel("Relationship to scholar")).toHaveValue("Parent");
    await page.getByLabel("Relationship to scholar").selectOption("Guardian");
    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    await expect.poll(async () => {
      const record = await admin.from("profiles").select("onboarding_data").eq("id", id).single();
      return record.data?.onboarding_data?.relationship_to_scholar;
    }).toBe("Guardian");
    await page.reload();
    await expect(page.getByLabel("Relationship to scholar")).toHaveValue("Guardian");
    // Direct URL access cannot grant this Family member Scholar-Athlete authority.
    await page.goto("/scholar-athlete-os");
    await page.waitForURL(url => url.pathname === "/family-os", { timeout: 15000 });
    await page.goto("/brand-partner-os");
    await page.waitForURL(url => url.pathname === "/family-os", { timeout: 15000 });
    await expect(page.getByRole("heading", { name: /Scholar-Athlete/i })).toHaveCount(0);
    const finalRecord = await admin.from("profiles").select("role,profile_mode,onboarding_data").eq("id", id).single();
    expect(finalRecord.data).toMatchObject({
      role: "family", profile_mode: "family",
      onboarding_data: {
        relationship_to_scholar: "Guardian",
        dependent_name: "Existing Scholar",
        family_focus: ["Academic monitoring"],
        private_planning_note: "Keep unchanged",
      },
    });
  } finally {
    const cleanup = await admin.auth.admin.deleteUser(id);
    if (cleanup.error) console.warn("Synthetic Family cleanup needs operator follow-up");
  }
});

const nonScholarRoles = [
  "family", "transition-youth", "mentor", "educator", "high-school-counselor",
  "coach", "college-coach", "college-admissions", "brand-partner",
  "employer", "district", "athlete-abroad", "other",
] as const;

for (const role of nonScholarRoles) {
  test(`${role} profile uses the role contract and persists an editable identity`, async ({ page }) => {
  const need = (key: string) => { const v = process.env[key]; if (!v) throw Error(`Missing ${key}`); return v; };
  const base = new URL(need("PLAYWRIGHT_BASE_URL"));
  const db = new URL(need("NEXT_PUBLIC_SUPABASE_URL"));
  if (need("PBOS_ALLOW_SYNTHETIC_AUTH_WRITE") !== "YES" ||
      !["localhost", "127.0.0.1"].includes(base.hostname) ||
      db.hostname === "oexgxnybeixwadgtdtzp.supabase.co") {
    throw Error("Role journey requires isolated local QA");
  }
  assertLocalSyntheticAuthTarget();
  const admin = createClient(db.toString(), need("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const email = `pbos-${role}-${randomUUID()}@example.com`;
  const password = `${randomBytes(24).toString("base64url")}Aa1!`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true,
    user_metadata: { role, profile_mode: role, synthetic: true } });
  if (created.error || !created.data.user) throw created.error || Error("Synthetic user not created");
  const id = created.data.user.id;
  try {
    const seed = await admin.from("profiles").upsert({
      id, role, profile_mode: role, requested_role: role,
      onboarding_completed: true, verification_status: "email_confirmed",
      first_name: "Role", last_name: "Before",
      onboarding_data: {
        first_name: "Role", last_name: "Before", full_name: "Role Before",
        private_test_marker: "preserve", community_safety_agreed: true
      }
    }, { onConflict: "id" });
    if (seed.error) throw seed.error;
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await solveLocalCaptcha(page);
    await page.getByRole("button", { name: "Log In", exact: true }).click();
    await page.waitForURL(url => url.pathname !== "/login", { timeout: 15000 });
    await page.goto("/profile");
    await expect(page).toHaveURL(url => url.pathname === "/profile");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByLabel("Last name", { exact: true })).toHaveValue("Before");
    await page.getByLabel("Last name", { exact: true }).fill("After");
    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    await expect.poll(async () => {
      const result = await admin.from("profiles").select("last_name,onboarding_data").eq("id", id).single();
      return result.data?.last_name;
    }).toBe("After");
    await page.reload();
    await expect(page.getByLabel("Last name", { exact: true })).toHaveValue("After");
    // Every role must land in its own OS route after profile completion.
    const expectedOS = PLAYBOOK_ROLES[role].osRoute;
    await page.goto(expectedOS);
    await expect(page).toHaveURL(new URL(expectedOS, base).toString());
    const final = await admin.from("profiles").select("role,profile_mode,onboarding_data").eq("id", id).single();
    expect(final.data).toMatchObject({
      role, profile_mode: role,
      onboarding_data: { last_name: "After", private_test_marker: "preserve", community_safety_agreed: true },
    });
    if (role === "other") {
      await page.setViewportSize({width:390,height:844});
      const rejected = await admin.from("community_partner_verification_requests").insert({
        partner_user_id:id, organization_name:"Demo organization", organization_type:"Nonprofit",
        official_email:email, service_area:"Bay Area", status:"rejected", service_scope_status:"rejected",
        reviewed_at:new Date(Date.now()-60000).toISOString(),
        review_notes:"No uploaded evidence found. Approval must remain unavailable; request documents from the applicant.",
      });
      if (rejected.error) throw rejected.error;
      await page.goto("/profile");
      await page.getByRole("button", {name:"Open verification documents"}).click();
      const upload = page.getByLabel("Upload Community Partner verification evidence");
      await expect(upload).toBeVisible();
      await expect(page.getByText(/request documents from the applicant/)).toHaveCount(0);
      const send = page.getByRole("button", {name:"Submit for another review"});
      await expect(send).toBeDisabled();
      await upload.setInputFiles({name:"example.pdf",mimeType:"application/pdf",
        buffer:Buffer.from("%PDF-1.4\n% Disposable verification fixture\n%%EOF")});
      await expect(send).toBeEnabled();
      await send.click();
      await expect(page.getByRole("heading", {name:"Community Partner verification is pending"})).toBeVisible();
      await page.reload();
      await expect(page.getByText(/updated documents are in the review queue/)).toBeVisible();
      const updated = await admin.from("community_partner_verification_requests")
        .select("status,service_scope_status,reviewed_at,review_notes").eq("partner_user_id",id).single();
      expect(updated.data).toEqual({status:"pending",service_scope_status:"pending",reviewed_at:null,review_notes:null});
    }
  } finally {
    if (role === "other") {
      const bucket = admin.storage.from("community-verification-evidence");
      const files = await bucket.list(id);
      const paths = files.data?.map(file => id + "/" + file.name) ?? [];
      if (paths.length) await bucket.remove(paths);
    }
    const cleanup = await admin.auth.admin.deleteUser(id);
    if (cleanup.error) console.warn("Synthetic role cleanup needs operator follow-up");
  }
  });
}


test("Family and Brand Partner cannot read or modify each other's private profile rows", async () => {
  const need = (key: string) => { const v = process.env[key]; if (!v) throw Error(`Missing ${key}`); return v; };
  const base = new URL(need("PLAYWRIGHT_BASE_URL"));
  const db = new URL(need("NEXT_PUBLIC_SUPABASE_URL"));
  if (need("PBOS_ALLOW_SYNTHETIC_AUTH_WRITE") !== "YES" ||
      !["localhost", "127.0.0.1"].includes(base.hostname) ||
      db.hostname === "oexgxnybeixwadgtdtzp.supabase.co") {
    throw Error("Cross-account RLS test may run only against isolated local Supabase");
  }
  assertLocalSyntheticAuthTarget();
  const admin = createClient(db.toString(), need("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anon = need("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const users: Array<{ id: string; email: string; password: string; role: string }> = [];
  try {
    for (const role of ["family", "brand-partner"]) {
      const email = `pbos-rls-${role}-${randomUUID()}@example.com`;
      const password = `${randomBytes(24).toString("base64url")}Aa1!`;
      const created = await admin.auth.admin.createUser({ email, password, email_confirm: true,
        user_metadata: { role, profile_mode: role, synthetic: true } });
      if (created.error || !created.data.user) throw created.error || Error("Synthetic account creation failed");
      const id = created.data.user.id;
      users.push({ id, email, password, role });
      const seed = await admin.from("profiles").upsert({ id, role, profile_mode: role,
        onboarding_completed: true, verification_status: "email_confirmed",
        onboarding_data: { private_test_marker: `owner-${role}` }
      }, { onConflict: "id" });
      if (seed.error) throw seed.error;
    }
    for (const actor of users) {
      const other = users.find(u => u.id !== actor.id)!;
      const client = createClient(db.toString(), anon, { auth: { persistSession: false, autoRefreshToken: false } });
      const login = await client.auth.signInWithPassword({ email: actor.email, password: actor.password });
      if (login.error) throw login.error;
      const own = await client.from("profiles").select("id,onboarding_data").eq("id", actor.id).maybeSingle();
      expect(own.error).toBeNull();
      expect(own.data?.onboarding_data).toMatchObject({ private_test_marker: `owner-${actor.role}` });
      const foreign = await client.from("profiles").select("id,onboarding_data").eq("id", other.id).maybeSingle();
      expect(foreign.error).toBeNull();
      expect(foreign.data).toBeNull();
      const attempted = await client.from("profiles").update({ bio: "Unauthorised write" })
        .eq("id", other.id).select("id");
      expect(attempted.error).toBeNull();
      expect(attempted.data).toEqual([]);
      const verified = await admin.from("profiles").select("bio,onboarding_data").eq("id", other.id).single();
      expect(verified.error).toBeNull();
      expect(verified.data?.bio).not.toBe("Unauthorised write");
      expect(verified.data?.onboarding_data).toMatchObject({ private_test_marker: `owner-${other.role}` });
      await client.auth.signOut();
    }
  } finally {
    for (const u of users) {
      const cleanup = await admin.auth.admin.deleteUser(u.id);
      if (cleanup.error) console.warn("Synthetic RLS account cleanup needs operator follow-up");
    }
  }
});

test.describe("Scholar Record summary on disposable local Supabase", () => {
  test("signed-in Scholar confirms, reloads, exports and removes a summary", async ({browser, request}) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Missing isolated Supabase configuration");
    assertLocalSyntheticAuthTarget();
    const admin = createClient(url, key, {auth:{autoRefreshToken:false, persistSession:false}});
    const email = `pbos-record-${randomUUID()}@example.com`;
    const password = randomBytes(24).toString("base64url") + "Aa1!";
    const created = await admin.auth.admin.createUser({
      email, password, email_confirm:true,
      user_metadata:{role:"scholar", profile_mode:"scholar", synthetic:true},
    });
    if (created.error || !created.data.user) throw new Error("Could not provision a test Scholar");
    const id = created.data.user.id;
    const context = await browser.newContext({baseURL:process.env.PLAYWRIGHT_BASE_URL});
    try {
      const page = await context.newPage();
      const profile = await admin.from("profiles").upsert({
        id, role:"scholar", profile_mode:"scholar", onboarding_completed:true,
        verification_status:"email_confirmed", first_name:"Record", last_name:"Example",
      }, {onConflict:"id"});
      if (profile.error) throw profile.error;
      const seed = await admin.from("playbook_records").insert({profile_id:id, created_by:id})
        .select("id").single();
      if (seed.error) throw seed.error;
      const stored = async () => {
        const row = await admin.from("playbook_records").select("summary")
          .eq("id",seed.data.id).single();
        if (row.error) throw row.error;
        return row.data.summary;
      };
      const endpoint = "/api/record/summary";
      expect((await request.get(endpoint, {headers:{"x-record-owner":id}})).status()).toBe(401);
      await page.goto("/login");
      await page.getByLabel("Email", {exact:true}).fill(email);
      await page.getByLabel("Password", {exact:true}).fill(password);
      await solveLocalCaptcha(page);
      await page.getByRole("button", {name:"Log In",exact:true}).click();
      await page.waitForURL(u => u.pathname !== "/login");
      await page.goto("/record");
      const draft = page.getByLabel("Draft a correction");
      await expect(draft).toBeVisible();
      expect((await page.request.get(endpoint, {headers:{"x-record-owner":randomUUID()}})).status()).toBe(403);
      const text = "My practice summary";
      await draft.fill(text);
      const click = (name: string) => page.getByRole("button", {name,exact:true}).click();
      await click("Review change");
      expect(await stored()).toBeNull();
      const confirm = async (name: string) => {
        const response = page.waitForResponse(r =>
          new URL(r.url()).pathname === endpoint && r.request().method() === "POST");
        await click(name);
        expect((await response).status()).toBe(200);
      };
      await confirm("Confirm and save");
      expect(await stored()).toBe(text);
      await page.reload();
      await expect(draft).toHaveValue(text);
      page.getByRole("button", {name:"Preview saved summary (PDF)"}).click();
      const [download] = await Promise.all([
        page.waitForEvent("download"), page.locator("dialog a[download]").click(),
      ]);
      await page.locator("dialog").getByText("Close",{exact:true}).click();
      const {execFileSync}=await import("node:child_process");
      const extract=(path:string)=>execFileSync("pdftotext",[path,"-"],{encoding:"utf8"}).replace(/\s+/g," ");
      expect(download.suggestedFilename()).toBe("playbook-summary.pdf");
      expect(extract(await download.path())).toContain(text);
      await click("Remove summary");
      await confirm("Confirm removal");
      expect(await stored()).toBeNull();
      await page.reload();
      await expect(draft).toHaveValue("");
      await expect(page.getByText("No summary saved.")).toBeVisible();

      await test.step("Filter and export saved achievements across database pages", async () => {
        const endpoint = "/api/record/achievements";
        expect((await request.get(endpoint, {headers:{"x-record-owner":id}})).status()).toBe(401);
        expect((await page.request.get(endpoint, {headers:{"x-record-owner":randomUUID()}})).status()).toBe(403);
        const other = await admin.auth.admin.createUser({
          email:`pbos-other-${randomUUID()}@example.com`, email_confirm:true,
          user_metadata:{role:"scholar", profile_mode:"scholar", synthetic:true},
        });
        if (other.error || !other.data.user) throw new Error("Could not provision comparison Scholar");
        const unrelated = other.data.user.id;
        try {
          const profile = await admin.from("profiles").upsert({
            id:unrelated, role:"scholar", profile_mode:"scholar", onboarding_completed:true,
          }, {onConflict:"id"});
          if (profile.error) throw profile.error;
          const foreign = await admin.from("playbook_records").insert({profile_id:unrelated}).select("id").single();
          if (foreign.error) throw foreign.error;
          const inserted = await admin.from("achievements").insert([
            ...Array.from({length:101}, (_,i) => ({
              record_id:seed.data.id, title:"Project " + i, category:"service", metadata:{note:"private"},
            })),
            {record_id:seed.data.id,title:"Music lesson",category:"creative"},
            {record_id:seed.data.id,title:"Deleted project",category:"service",deleted_at:new Date().toISOString()},
            {record_id:foreign.data.id,title:"Unrelated project",category:"service"},
          ]);
          if (inserted.error) throw inserted.error;
          await page.setViewportSize({width:390,height:844});
          await page.reload();
          const panel = page.getByRole("region",{name:"My saved achievements"});
          await expect(panel.getByText("102 of 102 match")).toBeVisible();
          await panel.getByRole("searchbox").fill("project");
          await expect(panel.getByText("101 of 102 match")).toBeVisible();
          panel.getByRole("button",{name:/Preview 101 achievements/}).click();
          const [file] = await Promise.all([
            page.waitForEvent("download"), page.locator("dialog a[download]").click(),
          ]);
          await page.locator("dialog").getByText("Close",{exact:true}).click();
          expect(file.suggestedFilename()).toBe("playbook-achievements.pdf");
          const contents=extract(await file.path());
          const titles=contents.match(/Project \d+/g)??[];
          expect(titles).toHaveLength(101);
          expect(new Set(titles)).toEqual(new Set(Array.from({length:101},(_,i)=>"Project "+i)));
          expect(contents).not.toMatch(/metadata|private|profile_id|record_id|playbook_records|ai_context/);
        } finally {
          const cleanup = await admin.auth.admin.deleteUser(unrelated);
          if (cleanup.error) throw cleanup.error;
        }
      });
    } finally {
      await context.close();
      const cleanup = await admin.auth.admin.deleteUser(id);
      if (cleanup.error) throw cleanup.error;
    }
  });
});

test("Scholar recovery consumes the link once and signs out before return login", async ({ page }) => {
  assertLocalSyntheticAuthTarget();
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const email = "recovery-" + randomUUID() + "@example.com";
  const created = await admin.auth.admin.createUser({email, email_confirm:true,
    user_metadata:{role:"scholar",profile_mode:"scholar",synthetic:true}});
  if (created.error) throw created.error;
  const id = created.data.user.id;
  try {
    const seed = await admin.from("profiles").upsert({id,role:"scholar",profile_mode:"scholar",onboarding_completed:true});
    if (seed.error) throw seed.error;
    const generated = await admin.auth.admin.generateLink({type:"recovery",email});
    if (generated.error) throw generated.error;
    const path = "/reset-password?type=recovery&token_hash=" + generated.data.properties.hashed_token;
    const password = randomBytes(24).toString("base64url") + "Aa1!";
    await page.setViewportSize({width:390,height:844});
    await page.goto(path);
    await mockPasswordRange(page);
    await page.getByLabel("New password",{exact:true}).fill(password);
    await page.getByLabel("Confirm new password",{exact:true}).fill(password);
    await page.getByRole("button",{name:"Update password"}).click();
    await expect(page.getByText("Your account is secure")).toBeVisible();
    await page.goto("/record");
    await expect(page).toHaveURL(url=>url.pathname==="/login");
    const denied = await page.request.get("/api/record/summary",{headers:{"x-record-owner":id}});
    expect(denied.status()).toBe(401);
    await page.setViewportSize({width:1280,height:900});
    for (const link of [path, "/reset-password?error_code=otp_expired", "/reset-password?type=recovery"]) {
      await page.goto(link);
      await expect(page.getByText(/invalid or has expired/)).toBeVisible();
      await expect(page.getByLabel("New password",{exact:true})).toHaveCount(0);
    }
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {auth:{persistSession:false,autoRefreshToken:false}});
    const login = await client.auth.signInWithPassword({email,password});
    expect(login.data.user?.id).toBe(id);
    await client.auth.signOut();
  } finally {
    const cleanup = await admin.auth.admin.deleteUser(id);
    if (cleanup.error) throw cleanup.error;
  }
});

test("back office authenticates an operator, resolves a case and denies revoked access",async({page})=>{
  assertLocalSyntheticAuthTarget();
  test.setTimeout(120000);
  const admin=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const email="office-"+randomUUID()+"@example.com";
  const password=randomBytes(24).toString("base64url")+"Aa1!";
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true});
  if(created.error) throw created.error;
  const id=created.data.user.id;
  try{
    const seed=await admin.from("profiles").upsert({id,full_name:"Operator fixture",role:"admin",is_active:true,is_admin:true});
    if(seed.error) throw seed.error;
    await page.setViewportSize({width:375,height:812});
    await page.goto("/login");
    await page.getByLabel("Email",{exact:true}).fill(email);
    await page.getByLabel("Password",{exact:true}).fill(password);
    await solveLocalCaptcha(page);
    await page.getByRole("button",{name:"Log In",exact:true}).click();
    await expect(page).toHaveURL(url=>url.pathname==="/admin");
    await expect(page.getByText("Active accounts",{exact:true})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
    await page.getByLabel("Find a workspace").fill("resolution");
    await page.getByRole("link",{name:/Support & resolution/}).click();
    await page.getByText("Open a case",{exact:true}).click();
    const issue="Test case "+randomUUID().slice(0,8);
    await page.getByLabel("Issue and reference").fill(issue);
    // Commit locally, then hide the first success from the browser.
    let firstRequestId="";
    let retried=false;
    await page.route("**/rest/v1/rpc/office_v1*",async route=>{
      const request=route.request();
      const command=request.method()==="POST" ? request.postDataJSON()?.command : null;
      if(command?.action!=="Create") return route.continue();
      expect(command.requestId).toMatch(/^[0-9a-f-]{36}$/i);
      if(firstRequestId){
        expect(command.requestId).toBe(firstRequestId);
        retried=true;
        return route.continue();
      }
      firstRequestId=command.requestId;
      const saved=await route.fetch();
      expect(saved.ok()).toBe(true);
      expect((await saved.json()).saved).toBe(true);
      await route.fulfill({response:saved,status:409,json:{message:"Simulated lost acknowledgement"}});
    });
    const create=page.getByRole("button",{name:"Create case"});
    await create.click();
    await expect(page.getByText(/Case creation unconfirmed/)).toBeVisible();
    await create.click();
    const row=page.getByRole("article").filter({hasText:issue});
    await expect(row).toHaveCount(1);
    expect(retried).toBe(true);
    const reference=await row.getByText(/^Ref · /).innerText();
    await row.getByText("Claim case").click();
    await row.getByText("Resolve",{exact:true}).click();
    await row.getByLabel("Outcome").fill("Fixture completed");
    await row.getByText("Save outcome").click();
    await expect(row.getByText("Resolved",{exact:true})).toBeVisible();
    await page.reload();
    await expect(row.getByText("Fixture completed")).toBeVisible();
    await expect(row).toHaveCount(1);
    await page.goto("/admin?area=security");
    const audit=page.getByRole("article").filter({hasText:reference.replace("Ref · ","Case ")});
    await expect(audit).toHaveCount(3);
    for(const action of ["Create","Claim","Resolve"]){
      await expect(audit.getByText(action,{exact:true})).toHaveCount(1);
    }
    await page.setViewportSize({width:1280,height:900});
    // Check the actual file against this request and the visible page of role counts.
    const reportReady=page.waitForResponse(response=>
      new URL(response.url()).pathname==="/rest/v1/rpc/office_v1" &&
      response.request().method()==="POST" && response.request().postDataJSON()?.section==="reports");
    await page.goto("/admin?area=reports");
    const report=await reportReady;
    expect(report.ok()).toBe(true);
    const {metrics,rows}=await report.json() as {metrics:Record<string,number>;rows:unknown[]};
    expect(metrics.Profiles).toBeGreaterThan(0);
    const exportLink=page.getByRole("link",{name:/Download totals/});
    await expect(exportLink).toBeVisible();
    const roles=page.getByRole("article");
    expect(rows.length).toBeGreaterThan(0);
    await expect(roles).toHaveCount(Math.min(rows.length,25));
    const displayed=await roles.evaluateAll(articles=>articles.map(article=>
      ["strong","b",":scope > div:nth-child(2) > span"].map(selector=>article.querySelector(selector)?.textContent)));
    const [file]=await Promise.all([page.waitForEvent("download"),exportLink.click()]);
    try{
      expect(file.suggestedFilename()).toBe("playbook-summary.csv");
      const path=await file.path();
      if(!path) throw Error("Missing report download");
      const csv=await readFile(path,"utf8");
      // Keep report contents and fixture identifiers out of failure logs.
      expect([email,id,issue,"Operator fixture","Fixture completed"].some(value=>csv.includes(value))).toBe(false);
      const expected=[
        ["Measure","Count","Details"],
        ...Object.entries(metrics).map(([key,value])=>[key,String(value),""]),
        ...displayed,
      ];
      const lines=csv.split("\r\n");
      expect(lines).toHaveLength(expected.length);
      for(const [i,fields] of expected.entries()){
        expect(lines[i]===fields.map(value=>'"'+value+'"').join(","),"CSV row "+(i+1)).toBe(true);
      }
    }finally{
      await file.delete();
    }
    for(const area of ["people","schools","colleges","partners","courses","events","communications","security"]){
      await page.goto("/admin?area="+area);
      await expect(page.getByRole("button",{name:"Previous",exact:true})).toBeVisible();
      await expect(page.getByText(/Records unavailable/)).toHaveCount(0);
    }
    await page.goto("/admin?area=reports");
    await expect(page.getByText(/Download totals/)).toBeVisible();
    // The same isolated operator must lose access on the next request, even with a valid session.
    const founderPage = await page.context().newPage();
    await founderPage.goto("/founder");
    await expect(founderPage.getByTestId("founder-command-center")).toBeVisible();
    const queue = () => page.request.get("/api/admin/verification");
    expect((await queue()).status()).toBe(200);
    const revoke=await admin.from("profiles").update({is_active:false}).eq("id",id);
    if(revoke.error) throw revoke.error;
    await page.getByRole("button",{name:"Refresh"}).click();
    await expect(page.getByText(/Records unavailable/)).toBeVisible();
    await expect(page.getByText(/Download totals/)).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(page.getByText("Active accounts",{exact:true})).toHaveCount(0);
    const denied = await queue();
    expect(denied.status()).toBe(403);
    expect(denied.headers()["cache-control"]).toContain("no-store");
    expect(await denied.json()).not.toHaveProperty("requests");
    for (const path of ["/founder", "/studio"]) {
      await founderPage.goto(path);
      await expect(founderPage).not.toHaveURL(url=>url.pathname===path);
      await expect(founderPage.getByTestId("founder-command-center")).toHaveCount(0);
      await expect(founderPage.getByRole("heading",{name:"Playbook Studio",exact:true})).toHaveCount(0);
    }
    await founderPage.close();
  }finally{
    const deleted=await admin.auth.admin.deleteUser(id);
    if(deleted.error) throw deleted.error;
  }
});
