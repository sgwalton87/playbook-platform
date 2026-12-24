import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";

// Render the real page with synthetic identity and inert navigation, without a server.
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents:
    'import {createRoot} from "react-dom/client"; import Home from "./app/home/page"; createRoot(document.getElementById("root")).render(<Home/>);' },
  jsx: "automatic", bundle: true, outdir: "out", write: false,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "offline", setup(b) {
    b.onResolve({filter: /^(next\/link|@\/lib\/supabaseClient)$/}, a => ({path: a.path, namespace: "offline"}));
    b.onLoad({filter: /.*/, namespace: "offline"}, a => ({resolveDir: process.cwd(), loader: "tsx", contents: a.path === "next/link"
      ? 'export default function Link({href,children}){return <a href={href}>{children}</a>}'
      : 'export const supabase=window.fixture;' }));
  }}],
});
const browser = await chromium.launch({channel:"chrome", headless:true, args:["--disable-background-networking"]});
try {
  for (const width of [375,1280]) {
    const page = await browser.newPage({viewport:{width,height:812}, isMobile:width===375, hasTouch:width===375, serviceWorkers:"block"});
    page.setDefaultTimeout(6000);
    const errors = [];
    const url = "https://fixture.invalid/home";
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", r => {
      if (r.request().url() === url && r.request().isNavigationRequest())
        return r.fulfill({contentType:"text/html", body:'<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>'});
      errors.push("unexpected network request");
      return r.abort();
    });
    await page.goto(url);
    await page.evaluate(() => {
      window.account = {id:"synthetic",role:"scholar",profile_mode:null,is_active:true,onboarding_completed:true};
      window.fixture = {
        auth: {
          getUser: async () => ({data:{user:{id:"synthetic"}}}),
          onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}),
        },
        from: table => ({select: () => ({eq: (field,id) => ({maybeSingle: async () => {
          if (table!=="profiles" || field!=="id" || id!=="synthetic") throw Error("wrong scope");
          return {data:{...window.account}};
        }})})}),
      };
    });
    for (const f of bundle.outputFiles) if (f.path.endsWith(".css")) await page.addStyleTag({content:f.text});
    await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".js")).text});
    const input = page.getByRole("textbox");
    await input.fill("Can I get my DSR sealed?");
    await input.press("Enter");
    await page.locator('a[href="/record"]').waitFor();
    await page.getByText(/haven’t verified/).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await page.getByRole("button",{name:"What is my next step?"}).click();
    await page.locator('a[href="/compass"]').waitFor();
    await page.evaluate(()=>{window.account.role="mentor"});
    await input.fill("Open the Feed");
    await page.getByText("Find guidance").click();
    await page.locator('a[href="/news"]').waitFor();
    assert.equal(await page.locator('a[href="/record"],a[href="/compass"],a[href="/feed"]').count(),0);
    await page.evaluate(()=>{window.account.is_active=false});
    await page.getByText("Find guidance").click();
    await page.getByText("Check setup").waitFor();
    assert.equal(await page.locator('a[href="/news"],form').count(),0);
    assert.equal(page.url(),url);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(width, "px | DSR, Compass, mentor handoff, revoked access | no outbound requests");
  }
} finally { await browser.close(); }
