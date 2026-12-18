import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";

async function mount(page: Page, component: "evidence" | "deferral" | "support") {
  const components = {
    evidence: ['CompassEvidence', './components/compass/CompassEvidence', '<CompassEvidence owner="scholar" />'],
    deferral: ['CompassDeferral', './components/compass/CompassDeferral', '<CompassDeferral owner="scholar" action="academic-next-step" title="Review transcript"><p>Confirm your credits</p></CompassDeferral>'],
    support: ['SupportRequest', './components/application-workspace/ApplicationSupportRequestPanel', '<SupportRequest />'],
  };
  const [name, source, markup] = components[component];
  const bundle = await build({
    stdin: {
      contents: `import {createRoot} from "react-dom/client";
        import ${name} from "${source}";
        createRoot(document.getElementById("fixture")).render(${markup});`,
      resolveDir: process.cwd(), loader: "tsx",
    },
    bundle: true, write: false, jsx: "automatic",
    plugins: [{ name: "fixture", setup(plugin) {
      plugin.onResolve({ filter: /^(@\/lib\/supabaseClient|next\/link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
      plugin.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({
        contents: args.path === "next/link"
          ? "export default function Link({children}) { return children }"
          : "export const supabase={rpc:async (...args)=>window.fixtureRpc(...args)};",
      }));
    } }],
  });
  await page.route("https://compass.invalid/", route => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body><main id='fixture'></main></body></html>",
  }));
  await page.goto("https://compass.invalid/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
}

test("Compass evidence rechecks permission and clears the previous result", async ({ page }) => {
  await page.route("**/api/record/achievements", route => route.fulfill({
    json: { version: 1, items: [{ sourceId: "achievement", title: "Art portfolio" }], next: null },
  }));
  let seen = 0;
  await page.route("**/api/record/evidence?*", route => {
    expect(route.request().headers()["x-record-owner"]).toBe("scholar");
    return ++seen === 1
      ? route.fulfill({ json: { items: [{ title: "Reviewed artwork", issuedAt: "2026-12-17" }], more: false } })
      : route.fulfill({ status: 403, json: {} });
  });
  await mount(page, "evidence");
  await page.getByRole("button", { name: "Review achievement evidence" }).click();
  const open = page.getByRole("button", { name: "Check evidence for Art portfolio" });
  await open.click();
  await expect(page.getByText(/Reviewed artwork/)).toBeVisible();
  await open.click();
  await expect(page.getByText(/Could not confirm evidence/)).toBeVisible();
  await expect(page.getByText(/Reviewed artwork/)).toHaveCount(0);
  expect(seen).toBe(2);
});

test("Compass cancels a draft schedule, restores a saved deferral and resurfaces it when due", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-17T12:00:00Z") });
  let due: string | null = null;
  let writes = 0;
  await page.exposeFunction("fixtureRpc", (name: string, args: { command: string; defer_until: string }) => {
    expect(name).toBe("compass_deferral");
    if (args.command === "schedule") { writes++; due = args.defer_until; }
    return { data: { dueAt: due, checkedAt: "2026-12-17T12:00:00Z" } };
  });
  await mount(page, "deferral");
  await page.getByRole("button", { name: "Defer" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(writes).toBe(0);
  await page.getByRole("button", { name: "Defer" }).click();
  const localDate = await page.evaluate(() => {
    const date = new Date(Date.now() + 120000);
    return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  await page.getByLabel(/Revisit Review transcript/).fill(localDate);
  await page.getByRole("button", { name: "Save date" }).click();
  await expect(page.getByText(/Deferred until/)).toBeVisible();
  await expect(page.getByText("Confirm your credits")).toHaveCount(0);
  await mount(page, "deferral");
  await expect(page.getByText(/Deferred until/)).toBeVisible();
  await page.clock.fastForward(180000);
  await expect(page.getByText("Confirm your credits")).toBeVisible();
  expect(writes).toBe(1);
});

test("Cancel sends zero requests and delivery status checks keep the same request ID", async ({ page }) => {
  const requests: Record<string, string>[] = [];
  await page.route("**/api/pbos/application-support", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: {
      workspaces: [{ id: "workspace", opportunity_name: "Sample application" }],
      relationships: [{ id: "supporter", supporter_email: "support@example.invalid", relationship: "mentor" }],
      categories: ["OTHER"],
    } });
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: requests.length === 1 ? 202 : 201, json: { ok: true, request: { requestId: "saved-request" } } });
  });
  await mount(page, "support");
  async function review() {
    await page.getByLabel("Application workspace").selectOption("workspace");
    await page.getByLabel("Authorized supporter").selectOption("supporter");
    await page.getByLabel("Support category").selectOption("OTHER");
    await page.getByLabel("What support do you need?").fill("Please review my application.");
    await page.getByRole("button", { name: "Review request" }).click();
  }
  await review();
  await page.getByRole("button", { name: "Cancel request" }).click();
  expect(requests).toHaveLength(0);
  await review();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/delivery is unconfirmed/)).toBeVisible();
  await page.getByRole("button", { name: "Check status" }).click();
  await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
});
