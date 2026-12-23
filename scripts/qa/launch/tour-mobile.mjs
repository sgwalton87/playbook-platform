// Offline component check. No hosted authentication, Next server or release verdict.
import { chromium } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import {createRoot} from "react-dom/client";
    import Tutorial from "./app/tutorial/page";
    import {PUBLIC_ONBOARDING_ROLES,PLAYBOOK_ROLES} from "./lib/roles/registry";
    window.roles = PUBLIC_ONBOARDING_ROLES.map(id=>[id,PLAYBOOK_ROLES[id].osRoute]);
    createRoot(document.getElementById("root")).render(<Tutorial/>);
  ` },
  jsx: "automatic", bundle: true, write: false,
  define: { "process.env":"{}", "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: {width: 375,height: 812}, isMobile: true,
    hasTouch: true, serviceWorkers: "block" });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const url = "https://tour.invalid/tutorial";
  let owner = "fiction-a", role = "scholar";
  const saved = new Map();
  await page.route("**/*", async route => {
    const req = route.request();
    if (req.url() === url) return route.fulfill({contentType:"text/html",
      body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/app.js"></script>'});
    if (req.url() === "https://tour.invalid/app.js") return route.fulfill({
      contentType:"application/javascript",body:bundle.outputFiles[0].text});
    if (req.url() !== "https://tour.invalid/api/guided-tour/progress") return route.abort();
    const key = owner + "/" + role;
    if (req.method() === "PATCH") {
      const change = req.postDataJSON();
      if (change.owner !== owner || change.role !== role || !change.checked || !change.id)
        return route.fulfill({status:409,json:{}});
      saved.set(key,[change.id]);
    }
    return route.fulfill({json:{owner,role,reviewed:saved.get(key) ?? []}});
  });
  const check = async percent => {
    await page.locator('progress[value="'+percent+'"]').waitFor();
    assert.equal(await page.locator("input:checked").count(), percent / 20);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true,role);
  };
  await page.goto(url);
  assert.deepEqual(errors,[]);
  const roles = await page.evaluate(()=>window.roles);
  assert.equal(new Set(roles.map(([id])=>id)).size,15);
  for (const [id,href] of roles) {
    role=id;
    owner="fiction-a";
    await page.reload();
    await check(0);
    assert.equal(await page.locator("header a").getAttribute("href"),href);
    await page.getByRole("checkbox").first().tap();
    await check(20);
    owner="fiction-b";
    await page.reload();
    await check(0);
    owner="fiction-a";
    await page.reload();
    await check(20);
    console.log("PASS",role);
  }
  assert.equal(saved.size,15);
  assert.deepEqual(errors,[]);
  console.log("15 roles, 375px, simulated account change on reload, no page errors");
} finally { await browser.close(); }
