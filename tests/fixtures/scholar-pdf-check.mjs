// Run from repository root. Chromium and Poppler are required. No account or remote calls.
import {buildSync} from 'esbuild';
import {chromium} from 'playwright';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {join} from 'node:path';

const js=buildSync({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import React from 'react';
import {createRoot} from 'react-dom/client';
import Record from './components/playbook-record/RecordDownload';
import SectionPdf from './components/playbook-record/SectionPdf';
const summary='I organized a financial literacy night and helped families compare college costs.';
const items=Array.from({length:101},(_,i)=>({sourceId:'PRIVATE-ID',title:'Project '+i,category:'Leadership',savedAt:'2026-12-12'}));
const nativeFetch=window.fetch;
window.fetch=async (input,opts)=>{
 if(String(input).startsWith("data:"))return nativeFetch(input,opts);
 if(input==='/api/record/learning'&&opts.headers['x-record-owner']==='fixture')return Response.json({version:1,requirements:[{subject:'English',yearsCompleted:0,yearsRequired:4}],credentials:[{name:'Community safety'}],badges:[{name:'College planning'}],summary:'PRIVATE'},{headers:{'Content-Disposition':'attachment; filename="playbook-learning.json"'}});
 if(input!='/api/record/export'||opts.headers['x-record-owner']!=='fixture')throw Error();
 return Response.json({version:1,exportedAt:'2026-12-15',summary,achievements:[items[0]],activities:[{name:'Peer tutoring',hours:14}],requirements:[{subject:'English',yearsCompleted:2,yearsRequired:4}],credentials:[{name:'Community safety'}],badges:[{name:'College planning'}],internal:'PRIVATE-NOTE'},
 {headers:{'Content-Disposition':'attachment; filename="playbook-record.json"'}})
};
createRoot(document.body).render(<><Record owner="fixture"/><SectionPdf label="Achievements" items={items}/><SectionPdf label="Summary" summary={summary}/><Record learning owner="fixture"/><SectionPdf label="Goal" draftTitle="My career goal" summary="Meet a coach"/><SectionPdf label="Resume" draftTitle="Résumé" summary="Team captain"/><SectionPdf label="Transcript" transcript={[{title:"Courses",lines:["Physics"]}]}/></>);
`},bundle:true,write:false,minify:true,jsx:'automatic'}).outputFiles[0].text;
// Leave embedded renderer resources available. Only the record API is mocked.
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'});
try{
 const p=await browser.newPage({viewport:{width:360,height:780}});
 p.setDefaultTimeout(6000);
 await p.addScriptTag({content:js});
 for(const [i,name] of ['Scholar','Achievements','Summary','Learning','Goal','Resume','Transcript'].entries()){
  const before=[];const track=x=>before.push(x);p.on('download',track);
  await p.locator('button').nth(i).click();
  await p.locator('dialog[open]').waitFor();
  assert.equal(before.length,0);p.off('download',track);
  const wait=p.waitForEvent('download');
  await p.locator('dialog a[download]').click();
  const dl=await wait,path=join(process.argv[2],name+'.pdf');
  await dl.saveAs(path);
  await p.getByRole('button',{name:'Close',exact:true}).click();
  const text=execFileSync('pdftotext',[path,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
  assert(!text.includes('PRIVATE'));
  assert(dl.suggestedFilename().endsWith('.pdf'));
  if(i===0)for(const term of ['English','Peer tutoring','Community safety','College planning','Project 0','families'])assert(text.includes(term),term);
  if(i===1)assert.equal(new Set(text.match(/Project \d+/g)).size,101);
  if(i===2)assert(text.includes('families')&&!text.includes('Project 0'));
  if(i===3)assert(text.includes('0 of 4 years')&&text.includes('College planning'));
  if(i>=4)assert(text.includes(['Meet a coach','Team captain','Physics'][i-4]));
  console.log('PASS',name)
 }
}finally{await browser.close()}
