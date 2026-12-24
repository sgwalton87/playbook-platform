// Render the real Start screen with synthetic profile, choice and navigation adapters.
// Never contact a provider or treat this fixture as a hosted acceptance run.
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader:"tsx", contents:`
    import { createRoot } from "react-dom/client";
    import StartPage from "./app/start/page";
    import { getOnboardingSteps } from "./lib/onboarding/engine";
    window.last = getOnboardingSteps("brand-partner").length - 1;
    createRoot(document.getElementById("root")).render(<StartPage/>);
  ` },
  bundle:true, write:false, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{ name:"offline", setup(b) {
    b.onResolve({filter:/^(next\/(navigation|image)|@\/components\/brand\/PlaybookLogo|@\/lib\/supabaseClient)$/},
      a=>({path:a.path,namespace:"offline"}));
    b.onLoad({namespace:"offline",filter:/.*/},()=>({contents:`
      export const supabase=window.client;
      const router={replace(url){window.destination=url}};
      export const useRouter=()=>router;
      export const useSearchParams=()=>new URLSearchParams("first=1&role=brand-partner");
      export default function Image(){return null}
    `}));
  }}],
});
const browser = await chromium.launch({channel:"chrome",headless:true,args:["--disable-background-networking"]});
try {
  for (const width of [320,390,430,1280]) {
    const page=await browser.newPage({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,serviceWorkers:"block"});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    const url="https://fixture.invalid/start";
    await page.route("**/*",r=>{
      if (r.request().url()===url && r.request().isNavigationRequest())
        return r.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:sans-serif}</style><div id="root"></div>'});
      errors.push("unexpected network");
      return r.abort();
    });
    await page.goto(url);
    await page.evaluate(()=>{
      window.actions=[];
      const receipt="11111111-1111-4111-8111-111111111111";
      window.client={
        auth:{onAuthStateChange(fn){window.change=fn;return {data:{subscription:{unsubscribe(){}}}}},getUser:async()=>({data:{user:{id:"fiction"}}})},
        from:()=> {
          const q={select:()=>q,eq:()=>q,in:async()=>({data:[]}),
            maybeSingle:async()=>({data:{id:"fiction",role:"brand-partner",profile_mode:"brand-partner",
              community_safety_agreed:true,community_safety_policy_version:"old",
              onboarding_data:{community_safety_agreed:true,onboarding_step_index:window.last}}}),
            upsert:async payload=>{
              if ("community_safety_agreed_at" in payload || "community_safety_policy_version" in payload) throw Error("auto-stamp");
              return {error:null};
            }};
          return q;
        },
        rpc:async(name,args)=>{
          window.actions.push(args.choice);
          if (name!=="onboarding_safety_choice") throw Error("unexpected RPC");
          // Exercise a stale acceptance response after the refusal.
          return {error:null,data:{owner:args.choice==="accept"?"different":"fiction",role:"brand-partner",
            version:args.expected_version,decision:args.choice==="read"?"review":args.choice,
            at:args.choice==="read"?null:"2026-12-24T00:00:00Z",receipt:args.choice==="read"?null:receipt}};
        },
      };
    });
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const box=page.getByRole("checkbox",{name:/I have read and agree/});
    await box.waitFor();
    const finish=page.getByRole("button",{name:"Finish + Create Profile"});
    assert.equal(await box.isChecked(),false);
    assert.equal(await finish.isDisabled(),true);
    assert.equal(await page.getByText("Skip for now").count(),0);
    await page.getByRole("button",{name:"Decline and pause setup"}).click();
    await page.getByText(/Safety agreement declined/).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.equal(await page.evaluate(()=>Array.from(document.querySelectorAll("button,input[type=checkbox]")).every(e=>{
      const b=e.getBoundingClientRect();return b.left>=0 && b.right<=innerWidth;
    })),true);
    await box.focus();
    await page.keyboard.press("Space");
    await finish.click();
    await page.getByText("Reload agreement").waitFor();
    assert.equal(await finish.isDisabled(),true);
    assert.deepEqual(await page.evaluate(()=>window.actions),["read","decline","accept"]);
    assert.equal(await page.evaluate(()=>window.destination),undefined);
    await page.evaluate(()=>window.change("SIGNED_OUT",null));
    await page.getByText("Reload",{exact:true}).waitFor();
    assert.equal(await page.getByText(/Receipt /).count(),0);
    assert.equal(await page.evaluate(()=>window.destination),"/login");
    assert.deepEqual(errors,[]);
    console.log(width,"px | legacy ignored, decline recorded, wrong owner blocked, controls in bounds, sign-out cleared");
    await page.close();
  }
} finally {await browser.close()}
