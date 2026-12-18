import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const publicSurfaces = [
  { route: "/", marker: /Playbook/i },
  { route: "/login", marker: /Log In|Sign Up/i },
  { route: "/about", marker: /Playbook/i },
] as const;

for (const surface of publicSurfaces) {
  test(`${surface.route} renders without blocking accessibility defects`, async ({ page }) => {
    const response = await page.goto(surface.route, { waitUntil: "domcontentloaded" });
    expect(response?.ok(), `${surface.route} should return a successful response`).toBe(true);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("body")).toContainText(surface.marker);

    const accessibility = await new AxeBuilder({ page }).analyze();
    const blocking = accessibility.violations.filter((violation) =>
      ["serious", "critical"].includes(violation.impact ?? ""),
    );
    expect(blocking, `${surface.route} has serious or critical accessibility violations`).toEqual([]);
  });
}

test("public navigation does not overflow the viewport", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("ARCH-03 | suggestions remain drafts across edit, defer, dismiss, undo and reload", async ({ page }) => {
  // Exercise the shipped React editors without authenticating as a real learner.
  const { build } = await import("esbuild");
  const bundle = await build({
    stdin: {
      contents: `
        import {createRoot} from "react-dom/client";
        import SummaryReview from "./components/playbook-record/SummaryReview";
        import Choice from "./components/recommendations/RecommendationChoice";
        createRoot(document.getElementById("fixture")).render(<main>
          <h1>Scholar Record</h1>
          <SummaryReview owner="synthetic-learner" />
          <Choice title="Plan" text="Ask a mentor" />
        </main>);
      `,
      resolveDir: process.cwd(), loader: "tsx",
    },
    tsconfig: "tsconfig.json", bundle: true, write: false, outdir: "out",
    loader: { ".css": "local-css" }, jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const script = bundle.outputFiles.find(file => file.path.endsWith(".js"))!.text;
  const style = bundle.outputFiles.find(file => file.path.endsWith(".css"))!.text;
  const writes: string[] = [];
  let sourceReadable = true;
  const fixture = "https://example.invalid/mission-five";
  await page.route("**/*", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== "GET") {
      writes.push(path);
      return route.abort();
    }
    if (req.url() === fixture) return route.fulfill({contentType:"text/html",
      body:'<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test Record</title><style>*{box-sizing:border-box}'+style+'</style></head><body><div id="fixture"></div><script src="/fixture.js"></script></body></html>'});
    if (path === "/fixture.js") return route.fulfill({contentType:"application/javascript",body:script});
    if (req.headers()["x-record-owner"] !== "synthetic-learner") return route.abort();
    if (path === "/api/record/summary") return route.fulfill({json:{record:{id:"one",summary:"Saved original",revision:"v1"}}});
    if (path === "/api/record/achievements") return sourceReadable
      ? route.fulfill({json:{version:1,next:null,items:[{sourceId:"art",title:"Art",verified:true}]}})
      : route.fulfill({status:403,json:{}});
    return route.abort();
  });
  await page.goto(fixture);
  const click = (name:string) => page.getByRole("button",{name,exact:true}).click();
  const draft = page.getByLabel("Draft a correction");
  const choose = async () => {
    await click("Suggest wording from an achievement");
    await page.getByLabel("Pick a saved achievement").selectOption("art");
  };
  await expect(draft).toHaveValue("Saved original");
  await draft.fill("My unsaved work");
  await choose();
  await click("Dismiss suggestion");
  await expect(draft).toHaveValue("My unsaved work");
  await choose();
  await page.getByLabel("Edit suggestion").fill("My edited suggestion");
  await click("Decide later");
  await click("Resume suggestion");
  await expect(page.getByLabel("Edit suggestion")).toHaveValue("My edited suggestion");
  await click("Use in draft");
  await expect(draft).toHaveValue("My edited suggestion");
  await click("Undo suggested wording");
  await expect(draft).toHaveValue("My unsaved work");
  await click("Review change");
  await expect(page.getByRole("button",{name:"Confirm and save"})).toBeVisible();
  await click("Dismiss change");
  await expect(draft).toHaveValue("Saved original");
  const group = page.getByRole("group",{name:"Choice for Plan"});
  for (const name of ["Edit","Defer","Accept","Dismiss"]) {
    const button = group.getByRole("button",{name,exact:true});
    await button.focus();
    await button.press("Enter");
    if (name==="Edit") await group.getByRole("textbox").fill("Discuss my goals");
    else await expect(button).toHaveAttribute("aria-pressed","true");
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(draft).toHaveValue("Saved original");
  await expect(group.getByRole("button",{name:"Dismiss"})).toHaveAttribute("aria-pressed","false");
  await draft.fill("Keep this typed draft");
  await choose();
  await click("Decide later");
  await page.evaluate(()=>{window.dispatchEvent(new Event("offline"));window.dispatchEvent(new Event("online"));});
  await expect(page.getByRole("button",{name:"Resume suggestion"})).toHaveCount(0);
  await expect(draft).toHaveValue("Keep this typed draft");
  sourceReadable=false;
  await click("Suggest wording from an achievement");
  await expect(page.getByText("Could not load achievements. Check your sign-in and try again.")).toBeVisible();
  await expect(page.getByRole("button",{name:"Use in draft"})).toHaveCount(0);
  expect(writes).toEqual([]);
});
