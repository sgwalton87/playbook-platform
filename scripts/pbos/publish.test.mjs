import {test,vi,afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {scope,decide,routeFor,deploy,parseVercelResponse} from './publish.mjs';

const ref='agent/genesis-048-requirement-rec-02-99e8b58305';
const ui='components/recommenders/RecommenderWorkflowDashboard.tsx';
const pr={head:{ref,repo:{full_name:'sgwalton87/playbook-platform'},sha:'a'.repeat(40)},
  base:{ref:'main'},user:{login:'github-actions[bot]'},commits:1,changed_files:3,mergeable_state:'clean'};
const config={git:{deploymentEnabled:{main:false}}};
const next={git:{deploymentEnabled:{main:false,[ref]:false}}};
const files=[{filename:ui,status:'modified',additions:1,deletions:0},
  {filename:'vercel.json',status:'modified'},
  {filename:'docs/INTELLIGENCE/REC-02_SELF_CHECK.md',status:'added'}];
const checks=['Dependency security audit','validate','Public browser QA']
  .map(name=>({name,app:{slug:'github-actions'},conclusion:'success'}));

test('accept only one bounded UI addition and its documentation and preview guard',()=>{
  assert.equal(scope(pr,files,config,next),ui);
  for(const change of [{changed_files:4},{commits:2},{user:{login:'other'}},{base:{ref:'dev'}}]){
    assert.throws(()=>scope({...pr,...change},files,config,next));
  }
  for(const change of [{filename:'app/api/auth/route.ts'},{deletions:1},{additions:101}]){
    assert.throws(()=>scope(pr,[{...files[0],...change},...files.slice(1)],config,next));
  }
  assert.throws(()=>scope(pr,files,config,config));
  assert.throws(()=>scope(pr,files,config,{...next,buildCommand:'unapproved'}));
});
test('a draft only becomes ready',()=>assert.equal(decide({...pr,draft:true},'APPROVED',checks),'ready'));
test('never merge without current approval, clean status and successful checks',()=>{
  assert.equal(decide(pr,'REVIEW_REQUIRED',checks),'hold');
  assert.equal(decide({...pr,mergeable_state:'blocked'},'APPROVED',checks),'hold');
  for(const conclusion of [null,'failure','skipped','neutral','cancelled']){
    assert.equal(decide(pr,'APPROVED',[{...checks[0],conclusion},...checks.slice(1)]),'hold');
  }
  assert.equal(decide(pr,'APPROVED',[]),'hold');
  assert.equal(decide(pr,'APPROVED',checks),'merge');
  assert.equal(decide({...pr,merged:true},'APPROVED',checks),'deploy');
});
test('reject unknown routes',()=>{
  assert.equal(routeFor(ui),'recommenders');
  assert.equal(routeFor('app/scholarships/page.tsx'),'scholarships');
  assert.throws(()=>routeFor('components/unknown.tsx'));
});

afterEach(()=>vi.unstubAllEnvs());
const plan={action:'deploy',head:pr.head.sha,main:'b'.repeat(40),base:'c'.repeat(40),path:ui};
function fixture(){
  vi.stubEnv('INCLUDED_HEAD',plan.head);
  vi.stubEnv('PREVIOUS','dpl_previous');
  vi.stubEnv('VERCEL_TOKEN','fixture-only');
  const old={id:'dpl_previous',projectId:'prj_mZ74XbviZKKplwVYPU3FLhFNka73',readyState:'READY',
    target:'production',meta:{githubCommitSha:plan.base}};
  const next={...old,id:'dpl_candidate',meta:{githubCommitSha:plan.main}};
  let active=old;
  const writes=[];
  return {writes,services:{
    read:()=>({sha:plan.main}),wait:async()=>{},changes:()=>[],
    pageFetch:async()=>({ok:true,text:async()=>'data-dpl-id="dpl_candidate"'}),
    request:async(path,body)=>{
      if(body){
        writes.push(path);
        if(path==='v13/deployments'){
          assert.equal(body.gitSource.sha,plan.main);
          active=next;
        }else if(path.endsWith('/rollback/dpl_previous')) active=old;
        else throw Error('Unexpected write');
      }
      return active;
    }
  }};
}
test('no deployment request without matching cost grant, baseline and rollback ID',async()=>{
  const {writes,services}=fixture();
  await assert.rejects(deploy({...plan,head:'d'.repeat(40)},services));
  await assert.rejects(deploy(plan,{...services,changes:()=>['package-lock.json']}));
  vi.stubEnv('PREVIOUS','dpl_other');
  await assert.rejects(deploy(plan,services));
  assert.deepEqual(writes,[]);
});
test('simulated delivery verifies the pinned deployment',async()=>{
  const {writes,services}=fixture();
  await deploy(plan,services);
  assert.deepEqual(writes,['v13/deployments']);
});
test('simulated bad live response restores the previous deployment',async()=>{
  const {writes,services}=fixture();
  await assert.rejects(deploy(plan,{...services,pageFetch:async()=>({ok:false})}));
  assert.equal(writes.length,2);
  assert(writes[1].endsWith('/rollback/dpl_previous'));
});
test('empty rollback response does not interrupt alias verification',async()=>{
  for(const status of [201,204]) assert.deepEqual(await parseVercelResponse(new Response(null,{status})),{});
  await assert.rejects(parseVercelResponse(new Response(null,{status:200})));
});
