// Offline T04 browser regression. Real SessionGuard and storage events,
// simulated Auth, history events, clock and private child. No provider evidence.
import { chromium } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";

const origin = "https://session.invalid";
const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import {createRoot} from "react-dom/client";
    import Guard from "./components/auth/SessionGuard";
    import "./app/globals.css";
    createRoot(document.getElementById("root")).render(
      <Guard><input aria-label="Private draft" /></Guard>);
  ` },
  jsx: "automatic", bundle: true, write: false, outfile: "guard.js",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [{ name: "synthetic-auth", setup(builder) {
    const modules = new Map([
      ["next/navigation", "export const usePathname = () => location.pathname;"],
      ["next/link", "export default function Link(props){return <a {...props}/>;}"],
      ["@/lib/supabaseClient", `
        window.exits = [];
        window.viewer = "first";
        export const supabase = {auth:{
          onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}),
          getUser: async () => {
            if (window.hold) await new Promise(resolve => {window.resume = resolve;});
            return {data:{user:{id:window.viewer}}};
          },
          signOut: async ({scope}) => {
            window.exits.push(scope);
            throw new Error("offline-fixture");
          }
        }};
      `],
    ]);
    builder.onResolve({filter:/.*/}, ({path}) => modules.has(path) ? {path, namespace:"fixture"} : undefined);
    builder.onLoad({filter:/.*/, namespace:"fixture"}, ({path}) => ({
      resolveDir:process.cwd(), loader:"tsx", contents:modules.get(path),
    }));
  }}],
});
const script = outputFiles.find(file => file.path.endsWith(".js")).text;

// Explicit DOM-only mode for machines without Chromium. Storage delivery and
// wall time are simulated here. This mode never reports a browser pass.
async function simulateTabs() {
  const { JSDOM } = await import("jsdom");
  const { setTimeout: wait } = await import("node:timers/promises");
  const key = "playbook:last-session-activity";
  let now = Date.parse("2026-12-26T21:00:02Z");
  const tabs = ["/dashboard","/messages"].map(path => new JSDOM('<div id="root"></div>', {
    url:origin+path, runScripts:"outside-only", pretendToBeVisual:true,
  }).window);
  const [first,second] = tabs;
  async function until(condition, label) {
    for (let i=0;i<100;i++) {
      if (condition()) return;
      await wait(10);
    }
    assert.fail(label);
  }
  const warnings = () => tabs.filter(w => w.document.querySelector('[role="alertdialog"]')).length;
  const advance = async ms => {
    now += ms;
    for (const w of tabs) w.dispatchEvent(new w.Event("focus"));
    await wait(15);
  };
  try {
    for (const w of tabs) {
      w.Date.now = () => now;
      w.eval(script);
      await until(() => w.document.querySelector("input"),"private view never opened");
    }
    const input = second.document.querySelector("input");
    input.value = "synthetic draft";
    second.hold = true;
    for (const event of ["pagehide","pageshow"]) {
      second.dispatchEvent(new second.PageTransitionEvent(event,{persisted:true}));
    }
    await until(() => second.resume && input.style.display === "none","history restore exposed draft");
    second.resume();
    await until(() => input.style.display !== "none" && input.isConnected,"verified viewer did not resume");
    assert.equal(input.value,"synthetic draft");
    await advance(241000);
    await until(() => warnings() === 2,"missing warning");
    first.document.querySelector("button").click();
    const activity = first.localStorage.getItem(key);
    assert.equal(activity,String(now));
    second.localStorage.setItem(key,activity);
    second.dispatchEvent(new second.StorageEvent("storage",{key,newValue:activity}));
    await until(() => warnings() === 0,"cross-tab extension failed");
    await advance(241000);
    await until(() => warnings() === 2,"second warning missing");
    await advance(61000);
    await until(() => tabs.every(w => w.document.body.textContent.includes("Reload to retry")),"missing offline lock");
    for (const w of tabs) {
      assert.equal(w.document.querySelector("input"),null);
      assert.deepEqual(Array.from(w.exits),["global","local"]);
      assert.equal(w.document.body.textContent.includes("offline-fixture"),false);
    }
    console.log("SIMULATED ONLY: two DOM windows, history recheck, warning, extension, expiry and failed sign-out lock");
  } finally {
    for (const w of tabs) w.close();
  }
}

if (process.argv.includes("--dom")) {
  await simulateTabs();
} else {
  await runChromium();
}

async function runChromium() {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),
    args:["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  try {
    for (const width of [320, 390, 1280]) {
      const context = await browser.newContext({
        offline:true, serviceWorkers:"block", viewport:{width,height:812}, isMobile:width < 600, hasTouch:width < 600,
      });
      context.setDefaultTimeout(4000);
      const errors = [];
      await context.route("**/*", route => {
        const req = route.request();
        if (req.method() === "GET" && ["/dashboard","/messages","/login"].some(path => req.url() === origin+path)) {
          return route.fulfill({contentType:"text/html",
            body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'});
        }
        errors.push("unexpected request");
        return route.abort();
      });
      await context.clock.install({time:new Date("2026-12-26T21:00:00Z")});
      await context.clock.pauseAt(new Date("2026-12-26T21:00:02Z"));
      const pages = [];
      for (const path of ["/dashboard","/messages"]) {
        const page = await context.newPage();
        page.on("pageerror", error => errors.push(error.name));
        await page.goto(origin+path);
        await page.addStyleTag({content:outputFiles.find(f => f.path.endsWith(".css")).text});
        await page.addScriptTag({content:script});
        await page.getByRole("textbox").waitFor();
        pages.push(page);
      }
      const [first, second] = pages;
      await second.getByRole("textbox").fill("synthetic draft");
      const restore = () => second.evaluate(() => {
        window.hold = true;
        window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));
        window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));
      });
      await restore();
      await second.getByRole("textbox").waitFor({state:"hidden"});
      assert.equal(await second.evaluate(() => typeof window.resume), "function");
      await second.evaluate(() => {window.hold = false; window.resume(); delete window.resume;});
      await second.getByRole("textbox").waitFor();
      assert.equal(await second.getByRole("textbox").inputValue(),"synthetic draft");
      // A separate tab with a hung identity check must stay closed after a late reply.
      const stalled = await context.newPage();
      stalled.on("pageerror", error => errors.push(error.name));
      await stalled.goto(origin+"/dashboard");
      await stalled.evaluate(() => { window.hold = true; });
      await stalled.addScriptTag({content:script});
      await stalled.waitForFunction(() => typeof window.resume === "function");
      await context.clock.fastForward(15001);
      await stalled.getByRole("button",{name:"Reload to retry"}).waitFor();
      await stalled.evaluate(() => { window.resume(); });
      await context.clock.runFor(50);
      await stalled.getByRole("button",{name:"Reload to retry"}).waitFor();
      assert.equal(await stalled.getByRole("textbox").count(),0);
      assert.deepEqual(await stalled.evaluate(() => window.exits),[]);
      await stalled.close();
      await context.clock.fastForward(241000);
      for (const page of pages) {
        await page.getByRole("alertdialog").waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
      }
      await first.getByRole("button",{name:"Stay signed in"}).press("Enter");
      for (const page of pages) await page.getByRole("alertdialog").waitFor({state:"hidden"});
      await context.clock.fastForward(241000);
      for (const page of pages) await page.getByRole("alertdialog").waitFor();
      await context.clock.fastForward(61000);
      for (const page of pages) {
        await page.getByRole("button",{name:"Reload to retry"}).waitFor();
        assert.equal(await page.getByRole("textbox").count(),0);
        assert.deepEqual(await page.evaluate(() => window.exits),["global","local"]);
        assert.equal((await page.locator("body").innerText()).includes("offline-fixture"),false);
      }
      assert.deepEqual(errors,[]);
      await context.close();
      console.log("PASS",width,"px, stalled verification, two tabs, history recheck, warning, extension, expiry and failed sign-out lock");
    }
  } finally {
    await browser.close();
  }
}
