import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const repo = 'sgwalton87/playbook-platform';
const env = process.env;
const domain = 'app.playbookseriesinc.org';
const project = 'prj_mZ74XbviZKKplwVYPU3FLhFNka73';
const team = 'team_uEIqx3HHy04a9D2ePf3NwRdl';
const sha = /^[a-f0-9]{40}$/;
const branch = /^agent\/genesis-048-requirement-([a-z]{3,4}-\d{2})-([a-f0-9]{10})$/;
const run = (cmd,...args) => execFileSync(cmd,args,{encoding:'utf8',maxBuffer:16777216}).trim();
const gh = path => JSON.parse(run('gh','api','repos/'+repo+'/'+path));
const bot = 'github-actions[bot]';

export function scope(pr,files,baseConfig,nextConfig) {
  const match = branch.exec(pr.head.ref);
  assert(match && pr.head.repo.full_name===repo && pr.base.ref==='main');
  assert(pr.user.login===bot && pr.commits===1 && sha.test(pr.head.sha));
  assert.equal(files.length,3);
  assert.equal(pr.changed_files,3);
  const ui=files.find(f=>/^(app|components)\/[\w/-]+\.tsx$/.test(f.filename));
  assert(ui && ui.status==='modified' && ui.deletions===0 && ui.additions<=100);
  assert(files.some(f=>f.filename==='docs/INTELLIGENCE/'+match[1].toUpperCase()+'_SELF_CHECK.md' && f.status==='added'));
  assert(files.some(f=>f.filename==='vercel.json' && f.status==='modified'));
  assert.equal(baseConfig.git.deploymentEnabled.main,false);
  const expected=structuredClone(baseConfig);
  expected.git.deploymentEnabled[pr.head.ref]=false;
  assert.deepEqual(nextConfig,expected);
  return ui.filename;
}

export function decide(pr,review,checks) {
  if(pr.draft) return 'ready';
  if(!pr.merged && (review!=='APPROVED'||pr.mergeable_state!=='clean')) return 'hold';
  if(checks.some(c=>!['success','skipped','neutral'].includes(c.conclusion))) return 'hold';
  for(const name of ['Dependency security audit','validate','Public browser QA']){
    if(!checks.some(c=>c.name===name && c.app.slug==='github-actions' && c.conclusion==='success')) return 'hold';
  }
  return pr.merged?'deploy':'merge';
}

function inspect() {
  const main=gh('commits/main').sha;
  assert.equal(main,env.GITHUB_SHA,'main moved');
  const rows=gh('pulls?state=all&base=main&sort=updated&direction=desc&per_page=100');
  for(const row of rows){
    if(row.user.login!==bot || !branch.test(row.head.ref) || row.head.repo?.full_name!==repo) continue;
    if(row.state==='closed' && (!row.merged_at || row.merge_commit_sha!==main)) continue;
    const pr=gh('pulls/'+row.number);
    const head=pr.head.sha;
    const parent=gh('commits/'+head).parents;
    if(parent.length!==1) continue;
    const base=parent[0].sha;
    if(!pr.merged && (base!==main||pr.state!=='open')) continue;
    if(pr.merged && pr.merge_commit_sha!==main) continue;
    assert.equal(branch.exec(pr.head.ref)[2],base.slice(0,10));
    const proof=pr.body.match(/https:\/\/github\.com\/sgwalton87\/playbook-platform\/actions\/runs\/(\d+)/);
    assert(proof && pr.body.includes(head) && pr.body.includes(base));
    const job=gh('actions/runs/'+proof[1]);
    assert(job.path==='.github/workflows/genesis-cycle.yml' && job.event==='schedule' &&
      job.head_branch==='main' && job.head_sha===base && job.conclusion==='success');
    const content=(ref,path)=>Buffer.from(gh('contents/'+path+'?ref='+ref).content,'base64');
    const config=ref=>JSON.parse(content(ref,'vercel.json'));
    const path=scope(pr,gh('pulls/'+pr.number+'/files'),config(base),config(head));
    assert(pr.body.includes(createHash('sha256').update(content(head,path)).digest('hex')));
    if(pr.merged){
      const commit=gh('commits/'+main);
      assert.equal(commit.parents[0].sha,base);
      assert.equal(commit.commit.tree.sha,gh('commits/'+head).commit.tree.sha);
      assert(gh('pulls/'+pr.number+'/reviews?per_page=100').some(r=>r.state==='APPROVED'&&r.commit_id===head&&r.user.login!==bot));
    }
    const review=JSON.parse(run('gh','pr','view',String(pr.number),'--repo',repo,'--json','reviewDecision')).reviewDecision;
    const checks=gh('commits/'+head+'/check-runs?per_page=100');
    assert.equal(checks.total_count,checks.check_runs.length);
    const action=decide(pr,review,checks.check_runs);
    if(action==='deploy' && env.INCLUDED_HEAD!==head){
      console.log('Held merged PR',pr.number,'pending confirmation of included usage for',head);
      continue;
    }
    return {action,number:pr.number,head,base,main,path};
  }
  return {action:'idle'};
}

export function runtimeChanges(previous,base){
  assert(sha.test(previous)&&sha.test(base));
  return run('git','diff','--name-only',previous,base,'--').split('\n')
    .filter(p=>p&&!/^(docs\/|\.github\/|tests\/)/.test(p));
}

async function vercel(path,body){
  const res=await fetch('https://api.vercel.com/'+path+'?teamId='+team,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+env.VERCEL_TOKEN,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  });
  assert(res.ok,'Vercel HTTP '+res.status);
  return parseVercelResponse(res);
}

export async function parseVercelResponse(res){
  const body=await res.text();
  if(!body.trim() && [201,204].includes(res.status)) return {};
  return JSON.parse(body);
}

export function routeFor(path){
  const route=path.match(/^app\/([a-z0-9/-]+)\/page\.tsx$/)?.[1];
  if(route) return route;
  if(path==='components/recommenders/RecommenderWorkflowDashboard.tsx') return 'recommenders';
  if(path.startsWith('components/intelligence-platform/')) return 'intelligence-platform';
  throw Error('No verified route mapping for '+path);
}

export async function deploy(plan, services={}){
  const request=services.request??vercel;
  const current=()=>request('v13/deployments/'+domain);
  const wait=services.wait??sleep;
  const changes=services.changes??runtimeChanges;
  const read=services.read??gh;
  const pageFetch=services.pageFetch??fetch;
  assert(env.VERCEL_TOKEN && env.INCLUDED_HEAD===plan.head && plan.action==='deploy');
  routeFor(plan.path);
  const old=await current();
  assert(old.id===env.PREVIOUS && old.projectId===project && old.readyState==='READY' && old.target==='production');
  assert.deepEqual(changes(old.meta.githubCommitSha,plan.base),[],'Production differs from the approved base');
  assert.equal(read('commits/main').sha,plan.main);
  const candidate=await request('v13/deployments',{project,name:'the-playbook',target:'production',
    gitSource:{type:'github',repoId:1273877600,ref:plan.main,sha:plan.main}});
  assert(/^dpl_[a-zA-Z0-9]+$/.test(candidate.id));
  console.log('Previous',old.id,'candidate',candidate.id,'commit',plan.main);
  for(let i=0;i<80;i++){
    await wait(10000);
    const status=await request('v13/deployments/'+candidate.id);
    assert(!['ERROR','CANCELED'].includes(status.readyState),'Deployment failed');
    if(status.readyState!=='READY') continue;
    const active=await current();
    if(active.id===old.id) continue;
    assert.equal(active.id,candidate.id,'A different release is live');
    try{
      assert.equal(active.meta.githubCommitSha,plan.main);
      const route=routeFor(plan.path);
      const page=await pageFetch('https://'+domain+'/'+route,{redirect:'error',signal:AbortSignal.timeout(20000)});
      assert(page.ok && (await page.text()).includes('data-dpl-id="'+candidate.id+'"'));
      console.log('Verified live deployment',active.id,route);
      return;
    }catch(error){
      if((await current()).id===candidate.id){
        await request('v1/projects/'+project+'/rollback/'+old.id,{});
        assert.equal((await current()).id,old.id,'Confirm rollback immediately');
      }
      throw error;
    }
  }
  throw Error('Deployment timed out. Inspect the alias before retrying.');
}

async function main(){
  const mode=process.argv[2];
  assert(env.GITHUB_REPOSITORY===repo && env.GITHUB_REF==='refs/heads/main');
  const plan=inspect();
  console.log(plan);
  if(mode==='inspect'){
    if(env.GITHUB_OUTPUT) for(const key of ['action','number','head']){
      if(plan[key]) appendFileSync(env.GITHUB_OUTPUT,key+'='+plan[key]+'\n');
    }
    return;
  }
  assert.equal(plan.head,env.HEAD);
  assert.equal(String(plan.number),env.NUMBER);
  if(mode==='deploy') return deploy(plan);
  assert(mode==='apply' && plan.action===env.EXPECTED);
  if(plan.action==='ready') run('gh','pr','ready',env.NUMBER,'--repo',repo);
  else {
    assert.equal(plan.action,'merge');
    const result=JSON.parse(run('gh','api','repos/'+repo+'/pulls/'+env.NUMBER+'/merge','-X','PUT','-f','merge_method=squash','-f','sha='+plan.head));
    assert(result.merged);
    console.log('Merged',result.sha);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
