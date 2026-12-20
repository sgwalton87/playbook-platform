import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { assertLocalSyntheticAuthTarget } from "./helpers/assertLocalSyntheticAuthTarget.mjs";
import { solveLocalCaptcha } from "./helpers/solveLocalCaptcha";

test.beforeEach(() => {
  assertLocalSyntheticAuthTarget();
  if (process.env.PLAYWRIGHT_BASE_URL !== "http://127.0.0.1:3000" ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:55421") {
    throw Error("Requires isolated runner addresses");
  }
});

test("unsigned verification requests are denied and not stored", async ({request}) => {
  const response = await request.get("/api/admin/verification", {maxRedirects:0});
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toContain("private");
  expect(response.headers()["cache-control"]).toContain("no-store");
});

for (const check of ["headers", "timeout", "revocation"]) {
  test("private operator workspace " + check, async ({page}) => {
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
      if (check === "headers") {
        for (const path of ["/admin", "/admin?area=reports", "/admin/verification"]) {
          const response = await page.request.get(path, {maxRedirects:0});
          expect(response.status()).toBe(200);
          const headers = response.headers();
          expect(headers["referrer-policy"]).toBe("no-referrer");
          expect(headers["x-content-type-options"]).toBe("nosniff");
          expect(headers["x-frame-options"]).toBe("DENY");
          expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
          expect(headers["cache-control"]).toContain("private");
          expect(headers["cache-control"]).toContain("no-store");
        }
      } else if (check === "timeout") {
        await page.clock.install();
        await page.goto("/admin?area=reports");
        await expect(page.locator("a[download]")).toHaveCount(1);
        let unblock!: () => void;
        const pending = new Promise<void>(resolve => { unblock=resolve; });
        const logout = page.waitForRequest(req => req.method()==="POST" &&
          new URL(req.url()).pathname === "/auth/v1/logout");
        await page.route("**/auth/v1/logout*", async route => {
          if (route.request().method() === "POST") await pending;
          await route.continue();
        });
        try {
          await page.clock.fastForward(241000);
          await expect(page.getByRole("alertdialog")).toBeVisible();
          await page.clock.fastForward(61000);
          await logout;
          await expect(page.getByRole("heading",{name:"Session locked"})).toBeVisible();
          await expect(page.locator("a[download]")).toHaveCount(0);
          await expect(page.getByRole("article")).toHaveCount(0);
          await expect(page.getByText("Active accounts",{exact:true})).toHaveCount(0);
        } finally {
          unblock();
        }
        await expect(page).toHaveURL(/login\?reason=session-timeout/);
        await page.goto("/admin");
        await expect(page).toHaveURL(url=>url.pathname==="/login");
      } else {
        await page.goto("/admin?area=support");
        await expect(page.getByRole("button",{name:"Previous",exact:true})).toBeVisible();
        await page.getByText("Open a case",{exact:true}).click();
        await page.getByLabel("Issue and reference").fill("Disposable support issue");
        const revoke = await admin.from("profiles").update({is_active:false}).eq("id",id);
        if (revoke.error) throw revoke.error;
        let submissions=0;
        page.on("request", request => {
          if (request.method()==="POST" && new URL(request.url()).pathname==="/rest/v1/rpc/office_v1"
             && request.postDataJSON()?.command) submissions++;
        });
        const denial=page.waitForResponse(r=>new URL(r.url()).pathname==="/rest/v1/rpc/office_v1"
          && r.request().method()==="POST");
        await page.getByRole("button",{name:"Create case"}).click();
        expect((await denial).status()).toBe(403);
        await expect(page.getByRole("button",{name:"Recheck access"})).toBeVisible();
        await expect(page.getByLabel("Issue and reference")).toHaveCount(0);
        await expect(page.getByRole("article")).toHaveCount(0);
        await Promise.all([page.waitForEvent("domcontentloaded"), page.getByRole("button",{name:"Recheck access"}).click()]);
        await expect(page.getByRole("button",{name:"Create case"})).toHaveCount(0);
        expect(submissions).toBe(1);
      }
    } finally {
      const cleanup=await admin.auth.admin.deleteUser(id);
      if (cleanup.error) throw cleanup.error;
    }
  });
}
