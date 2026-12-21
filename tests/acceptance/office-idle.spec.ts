import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { sections } from "@/lib/office/sections";
import { SESSION_ACTIVITY_STORAGE_KEY as key, SESSION_INACTIVITY_LIMIT_MS as limit } from "@/lib/auth/sessionTimeout";
import { assertLocalSyntheticAuthTarget } from "./helpers/assertLocalSyntheticAuthTarget.mjs";
import { solveLocalCaptcha } from "./helpers/solveLocalCaptcha";

test.use({ trace: "off", video: "off", screenshot: "off" });

async function withOperator(page: Page, check: (login: () => Promise<void>, issueLink: () => Promise<string>) => Promise<void>) {
  assertLocalSyntheticAuthTarget();
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const email = "local-" + randomUUID() + "@example.com";
  const password = randomBytes(24).toString("base64url") + "Aa1!";
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw Error("Local fixture unavailable");
  const id = created.data.user.id;
  try {
    const seed = await db.from("profiles").upsert({id,role:"admin",is_active:true,is_admin:true,full_name:"Local operator"});
    if (seed.error) throw Error("Local profile unavailable");
    const login = async () => {
      await page.goto("/login");
      await page.getByLabel("Email",{exact:true}).fill(email);
      await page.getByLabel("Password",{exact:true}).fill(password);
      await solveLocalCaptcha(page);
      await page.getByRole("button",{name:"Log In",exact:true}).click();
      await expect(page.getByText("Active accounts",{exact:true})).toBeVisible();
    };
    await login();
    await check(login, async () => {
      const link = await db.auth.admin.generateLink({ type: "magiclink", email });
      if (link.error || link.data.user.id !== id) throw Error("Local verification link unavailable");
      return "/auth/callback?type=email&token_hash=" + encodeURIComponent(link.data.properties.hashed_token);
    });
  } finally {
    const cleaned = await db.auth.admin.deleteUser(id);
    if (cleaned.error) throw Error("Failed local operator cleanup");
  }
}

test("touch navigation reaches all fourteen sections and loads records without finance", async ({page}) => {
  await withOperator(page, async () => {
    expect(sections).toHaveLength(14);
    expect(new Set(sections.map(s => s.id)).size).toBe(14);
    for (const section of [...sections.slice(1),sections[0]]) {
      await page.getByLabel("Find a workspace").fill(section.title);
      const href = section.id === "overview" ? "/admin" : "/admin?area=" + section.id;
      await page.getByRole("region",{name:"Search results"}).locator('a[href="'+href+'"]').tap();
      await expect(page.getByRole("heading",{name:section.title,exact:true,level:1})).toBeVisible();
      if (section.records) await expect(page.getByRole("button",{name:"Previous",exact:true})).toBeVisible();
      await expect(page.locator('a[href="/admin/workshop-finance"]')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      console.log("checked section", section.id);
    }
  });
});

test("public navigation preserves expiry and stalled logout never starts a report read", async ({page,context}) => {
  await withOperator(page, async login => {
    const report = await page.goto("/admin?area=reports");
    expect(report?.headers()["cache-control"]).toContain("no-store");
    expect(report?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(report?.headers()["x-frame-options"]).toBe("DENY");
    await expect(page.locator("a[download]")).toBeVisible();
    const expired = await page.evaluate(({key,limit}) => {
      const value = String(Date.now()-limit-1000);
      localStorage.setItem(key,value);
      return value;
    }, {key,limit});
    await page.goto("/login");
    await expect(page.getByLabel("Email",{exact:true})).toBeVisible();
    expect(await page.evaluate(k => localStorage.getItem(k),key)).toBe(expired);
    let reads = 0;
    let logout = false;
    let release!: () => void;
    const held = new Promise<void>(done => { release = done; });
    page.on("request", req => {
      if (new URL(req.url()).pathname === "/rest/v1/rpc/office_v1" && req.method() === "POST") reads++;
    });
    await page.route("**/auth/v1/logout**", async route => {
      if (route.request().method() === "POST") {
        logout = true;
        await held;
      }
      await route.continue();
    });
    try {
      await page.goto("/admin?area=reports",{waitUntil:"domcontentloaded"});
      await expect(page.getByText("Session locked",{exact:true})).toBeVisible();
      await expect.poll(() => logout).toBe(true);
      await page.keyboard.press("Enter");
      await expect(page.locator("a[download],article")).toHaveCount(0);
      expect(reads).toBe(0);
    } finally { release(); }
    await expect(page).toHaveURL(url => url.pathname === "/login" && url.searchParams.get("reason")==="session-timeout");
    expect(reads).toBe(0);
    expect((await context.cookies()).some(c => c.name.startsWith("sb-") && c.name.includes("auth-token"))).toBe(false);
    const denied = await page.request.get("/api/admin/verification");
    expect(denied.status()).toBe(401);
    expect(denied.headers()["cache-control"]).toContain("no-store");
    await login();
    expect(reads).toBeGreaterThan(0);
    expect(await page.evaluate(k => Number(localStorage.getItem(k)),key)).toBeGreaterThan(Number(expired));
  });
});

test("email callback removes credentials before exchange and rejects mixed or spent links", async ({page,context}) => {
  await withOperator(page, async (_login, issueLink) => {
    const path = await issueLink();
    let exchanges = 0;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/auth/v1/verify**", async route => {
      if (route.request().method() === "POST") {
        exchanges++;
        await held;
      }
      await route.continue();
    });
    const invalid = () => expect(page).toHaveURL(url =>
      url.pathname === "/check-email" && url.searchParams.get("status") === "invalid");
    try {
      await page.goto(path + "&code=ambiguous", {waitUntil:"domcontentloaded"});
      await invalid();
      expect(exchanges).toBe(0);
      await context.clearCookies();
      await page.evaluate(k => localStorage.setItem(k, "1"), key);
      const res = await page.goto(path, {waitUntil:"domcontentloaded"});
      expect(res?.headers()["referrer-policy"]).toBe("no-referrer");
      await expect.poll(() => exchanges).toBe(1);
      const address = new URL(page.url());
      expect(address.pathname === "/auth/callback" && !address.search && !address.hash).toBe(true);
      expect(await page.evaluate(k => localStorage.getItem(k),key)).toBe("1");
    } finally { release(); }
    await expect(page.getByText("Active accounts",{exact:true})).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/admin");
    const renewed = await page.evaluate(k => localStorage.getItem(k),key);
    expect(Number(renewed)).toBeGreaterThan(1);
    let replayReads = 0;
    page.on("request", req => {
      if (new URL(req.url()).pathname === "/rest/v1/rpc/office_v1" && req.method() === "POST") replayReads++;
    });
    await page.goto(path,{waitUntil:"domcontentloaded"});
    await invalid();
    expect(exchanges).toBe(2);
    expect(await page.evaluate(k => localStorage.getItem(k),key)).toBe(renewed);
    // Check-email has public role cards rendered as articles. Check Office content specifically.
    await expect(page.locator('p[role="status"]')).toContainText("That verification link is invalid or has expired");
    await expect(page.getByLabel("Find a workspace")).toHaveCount(0);
    await expect(page.getByText("Active accounts",{exact:true})).toHaveCount(0);
    await expect(page.locator("a[download],article time")).toHaveCount(0);
    await expect(page.getByText(/^Ref · /)).toHaveCount(0);
    expect(replayReads).toBe(0);
  });
});
