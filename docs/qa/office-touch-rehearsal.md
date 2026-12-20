# Back Office touch navigation rehearsal

Playbook OS Engineering · December 20, 2026

The offline component test uses [the Office denial fix](https://github.com/sgwalton87/playbook-platform/pull/528) at 58023bf0d15d7fecf8092f8c19b4928b2b678e8a. Run from a clean checkout of that exact commit with the locked dependencies and Chrome available. The fixture bundles the actual component and module CSS with esbuild. Playwright opens an isolated headless Chrome context in offline mode. A local Link substitute changes the selected section and the RPC stub supplies fixture data. The test excludes the application shell, Next routing, sign-in, live records and hosted exports.

On the Mac, each of 320, 375 and 768 px passed 14 headings, 13 round trips by touch, 10 fixture record views, no horizontal document overflow, hidden finance link and a download restricted to reports without the internal reference. Separately verify the complete hosted journey with the owner present.

```bash
test "$(git rev-parse HEAD)" = 58023bf0d15d7fecf8092f8c19b4928b2b678e8a && node <<'NODE'
const esbuild=require('esbuild'), {chromium}=require('playwright'), assert=require('node:assert/strict');
(async()=>{
const js=await esbuild.build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import {createRoot} from 'react-dom/client';
import Office from './app/admin/Office';
import {sections} from './lib/office/sections';
window.items=sections.map(({id,title,records})=>({id,title,records}));
const root=createRoot(document.querySelector('main'));
window.gotoArea=area=>root.render(<Office key={area} area={area} finance={false}/>);
window.gotoArea('overview');`},bundle:true,write:false,outdir:'out',jsx:'automatic',loader:{'.module.css':'local-css'},define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/^(next\/link|@\/lib\/supabaseClient)$/},a=>({path:a.path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({resolveDir:process.cwd(),loader:'tsx',contents:a.path==='next/link'?
 `export default function Link({href,onClick,...props}){return <a href={href} {...props} onClick={e=>{e.preventDefault();onClick?.();window.gotoArea(new URL(href,'https://local.invalid').searchParams.get('area')||'overview')}}/>}`:
 `export const supabase={rpc:async(name,args)=>({data:{metrics:{Profiles:42},rows:[{label:"Fixture "+args.section,ref:"private-reference",kind:"Kind",detail:"2 active",status:"2"}],asOf:"2026-12-20T00:00:00Z"}})};`}));
}}]});
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const page=await browser.newPage({viewport:{width:320,height:740},hasTouch:true,offline:true});
page.setDefaultTimeout(3500);
await page.setContent('<main></main>');
await page.addStyleTag({content:js.outputFiles.find(f=>f.path.endsWith('.css')).text});
await page.addScriptTag({content:js.outputFiles.find(f=>f.path.endsWith('.js')).text});
const items=await page.evaluate(()=>window.items);
assert.equal(items.length,14);
for(const width of [320,375,768]){
await page.setViewportSize({width,height:812});
let tables=0;
for(const item of items){
if(item.id!=='overview')await page.locator('a:has(strong)').filter({hasText:item.title}).first().tap();
await page.getByRole('heading',{name:item.title,exact:true}).waitFor();
if(item.records){await page.getByText('Fixture '+item.id,{exact:true}).waitFor(); tables++;}
assert.equal(await page.locator('a[href*="workshop-finance"]').count(),0);
assert.equal(await page.locator('a[download]').count(),item.id==='reports'?1:0);
if(item.id==='reports')assert(!decodeURIComponent(await page.locator('a[download]').getAttribute('href')).includes('private-reference'));
assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),width+' '+item.id+' overflow');
if(item.id!=='overview'){await page.getByText('← Overview',{exact:true}).tap(); await page.getByRole('heading',{name:items[0].title,exact:true}).waitFor();}
}
console.log('PASS',width,'14 headings, 13 round trips,',tables,'record views, no overflow, finance hidden and report-only CSV without references');
}
}finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,480));process.exitCode=1});
NODE
```
