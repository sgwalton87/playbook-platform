import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN})
try {
 for(const width of [320,390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const html=readFileSync('docs/design/canon/product-shell/patterns.html','utf8').replace('../../../../public/brand/playbook-logo.png','data:image/png;base64,'+readFileSync('public/brand/playbook-logo.png','base64'))
  const css=readFileSync('styles/playbook-tokens.css','utf8')
  await page.setContent(html.replace('<link rel="stylesheet" href="../../../../styles/playbook-tokens.css">','<style>'+css+'</style>'))
  assert.equal(await page.locator('header').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(7, 26, 53)')
  const screens=await page.locator('option').allTextContents()
  assert.equal(screens.length,8)
  for(const name of screens){
   await page.selectOption('select',name)
   const count=()=>page.locator('article').count()
   const all=await count()
   assert.ok(all>=2)
   const search=await page.isVisible('#query')
   const control=search?'#query':'#available'
   await page.focus(control)
   if(search){
    await page.keyboard.type('zzzz')
    assert.equal(await count(),0)
    assert.match(await page.locator('[role=status]').textContent(),/No matches/)
    await page.fill(control,({Badges:'service',Certificates:'leadership','Community events':'campus',Albums:'senior',Recruiting:'north'})[name])
   }else await page.keyboard.press('Space')
   assert.equal(await count(),name==='Events'?2:1)
   if(name==='Events') assert.match(await page.locator('#results').textContent(),/Unlimited/)
   await page.keyboard.press('Tab')
   assert.equal(await page.evaluate(()=>document.activeElement.id),'clear')
   await page.keyboard.press('Enter')
   assert.equal(await count(),all)
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
   assert.equal(await page.evaluate(()=>document.activeElement.id),control.slice(1))
   if(process.env.PREVIEW_DIR&&[390,1440].includes(width)&&['Events','Badges'].includes(name))await page.screenshot({path:resolve(process.env.PREVIEW_DIR,name+width+'.png')})
  }
  assert.deepEqual(errors,[])
  console.log(width,'passed',screens.length,'patterns')
  await page.close()
 }
} finally {await browser.close()}
