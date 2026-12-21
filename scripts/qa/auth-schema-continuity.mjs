// Run only on the ephemeral Actions database, after the ordered upgrade.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

const db = process.env.LOCAL_DATABASE_URL;
class TestFailure extends Error {}
const check = (ok, label) => { if (!ok) throw new TestFailure(label); };
check(process.env.GITHUB_ACTIONS === 'true' &&
  process.env.GITHUB_REF === 'refs/heads/qa/office-rollback-dec20' &&
  /^postgresql:\/\/postgres:postgres@127\.0\.0\.1:24[1-4][0-9]2\/postgres$/.test(db), 'Disposable CI only');
const expected = 'http://127.0.0.1:' + (Number(new URL(db).port) - 1);
const status = execFileSync('supabase', ['status','-o','env'], {encoding:'utf8'});
const value = name => status.match(new RegExp('^'+name+'="([^"]+)"$', 'm'))?.[1];
check(value('API_URL') === expected && value('ANON_KEY') && value('SERVICE_ROLE_KEY'), 'Unexpected local API');
const client = key => createClient(expected, value(key), {
  auth: {persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
});
const admin = client('SERVICE_ROLE_KEY');

// Same disposable DB and signing material. The second GoTrue process enforces
// leaked-password protection. Never point this probe at hosted services.
const base = process.env.LOCAL_AUTH_TEST;
check(/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(base),'Unexpected Auth address');
const pass = () => randomBytes(28).toString('hex') + 'Az1!';
const fixture = async (role) => {
  const email = randomUUID()+'@example.com';
  const password = pass();
  const username = 'qa'+randomBytes(6).toString('hex');
  const created = await admin.auth.admin.createUser({
    email,password,email_confirm:true,user_metadata:{role:'scholar',username}
  });
  const id = created.data.user?.id;
  check(!created.error && id,'Fixture creation');
  const initial = await admin.from('profiles').select('id,role,username').eq('id',id).single();
  check(initial.data?.username===username && initial.data.role==='scholar','Signup trigger profile');
  if (role==='admin') {
    const enabled=await admin.from('profiles').update({role,is_active:true,is_admin:true}).eq('id',id).select('is_admin').single();
    check(enabled.data?.is_admin===true,'Local operator setup');
  }
  const original = client('ANON_KEY');
  const login=await original.auth.signInWithPassword({email,password});
  check(login.data.user?.id===id && login.data.session?.access_token,'Original sign-in');
  return {email,password,id,username,token:login.data.session.access_token};
};
const offline=process.env.LOCAL_AUTH_OFFLINE;
check(/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(offline) && offline!==base,'Disposable offline Auth only');
async function auth(path,payload,token,unavailable=false) {
  const res = await fetch((unavailable?offline:base)+path,{
    method:path==='/user'?'PUT':'POST', redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify(payload)
  });
  return {status:res.status,body:await res.json()};
}
async function rest(path,token,body) {
  const res=await fetch(expected+'/rest/v1/'+path,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{apikey:value('ANON_KEY'),Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  });
  return {status:res.status,body:await res.json()};
}
function assertLeaked(res,label) {
  check(res.status===422 && res.body.weak_password?.reasons?.includes('pwned'),label);
  console.log('PASS',label);
}
function requireOutageDenial(result,operation) {
  check(result.status===500 && result.body.error_code==='unexpected_failure' &&
    !result.body.access_token && !result.body.user && !result.body.id,
    'Expected fail-closed '+operation+' HTTP '+result.status);
  console.log('PASS unavailable breach service blocks '+operation);
}
async function verify() {
  const known='Password123!';
  const scholar=await fixture('scholar');
  for (let i=0;i<2;i++) {
    const confirmed=await rest('rpc/initialize_playbook_profile',scholar.token,{desired_role:'scholar'});
    check(confirmed.status===200 && confirmed.body?.length===1 &&
      confirmed.body[0].verification_status==='email_confirmed' && confirmed.body[0].role==='scholar',
      'Callback confirmation');
  }
  const mismatch=await rest('rpc/initialize_playbook_profile',scholar.token,{desired_role:'mentor'});
  check(mismatch.status===403,'Callback role mismatch');
  console.log('PASS real signup trigger, repeated profile confirmation and conflicting role denial');
  const post=randomUUID();
  const insert=await admin.from('feed_posts').insert({id:post,user_id:scholar.id,
    post_type:'community',body:'Isolated owner record',visibility:'private'});
  check(!insert.error,'Local private record');
  const feed = async (token,visible,label) => {
    const r=await rest('feed_posts?select=id&id=eq.'+post,token);
    check(r.status===200 && Array.isArray(r.body) &&
      (visible?r.body.length===1 && r.body[0].id===post:r.body.length===0),label);
    console.log('PASS',label);
  };
  await feed(scholar.token,true,'existing owner can read private record');
  assertLeaked(await auth('/signup',{email:randomUUID()+'@example.invalid',password:known}),'direct signup rejects known breach');
  assertLeaked(await auth('/user',{password:known},scholar.token),'existing session update rejects known breach');
  requireOutageDenial(await auth('/signup',{email:randomUUID()+'@example.invalid',password:pass()},null,true),'signup');
  requireOutageDenial(await auth('/user',{password:pass()},scholar.token,true),'existing password change');
  const before=await auth('/token?grant_type=password',{email:scholar.email,password:scholar.password});
  check(before.status===200 && before.body.user?.id===scholar.id,'Pre-existing login');
  await feed(before.body.access_token,true,'second Auth process preserves owner and session claims');
  const link=await auth('/admin/generate_link',{type:'recovery',email:scholar.email},value('SERVICE_ROLE_KEY'));
  check(link.status===200 && link.body.hashed_token,'Local link generation');
  const payload={type:'recovery',token_hash:link.body.hashed_token};
  const recovery=await auth('/verify',payload);
  check(recovery.status===200 && recovery.body.user?.id===scholar.id && recovery.body.access_token,'Local recovery');
  const replay=await auth('/verify',payload);
  check(replay.status===403 && replay.body.error_code==='otp_expired' && !replay.body.access_token,'Replay denial');
  console.log('PASS recovery restricted to original account and replay denied');
  assertLeaked(await auth('/user',{password:known},recovery.body.access_token),'direct recovery rejects known breach');
  requireOutageDenial(await auth('/user',{password:pass()},recovery.body.access_token,true),'recovery password change');
  const unchanged=await auth('/token?grant_type=password',{email:scholar.email,password:scholar.password});
  check(unchanged.status===200 && unchanged.body.user?.id===scholar.id,'Pre-outage credential preserved');
  console.log('PASS failed changes preserve the original disposable credential');
  const password=pass();
  const changed=await auth('/user',{password},recovery.body.access_token);
  check(changed.status===200 && changed.body.id===scholar.id,'Clean recovery');
  await feed(scholar.token,false,'original session loses private record after reset');
  await feed(before.body.access_token,false,'second session loses private record after reset');
  const old=await auth('/token?grant_type=password',{email:scholar.email,password:scholar.password});
  check(old.status===400 && old.body.error_code==='invalid_credentials','Retired password');
  const restored=await auth('/token?grant_type=password',{email:scholar.email,password});
  check(restored.status===200 && restored.body.user?.id===scholar.id,'Restored account');
  const token=restored.body.access_token;
  const profile=await rest('profiles?select=id,username,role&id=eq.'+scholar.id,token);
  check(profile.status===200 && profile.body.length===1 && profile.body[0].username===scholar.username &&
    profile.body[0].role==='scholar','Profile continuity');
  await feed(token,true,'fresh login retains profile and private record with new password only');
  check((await rest('rpc/office_v1',token,{section:'reports'})).status===403,'Scholar denied Office');
  const operator=await fixture('admin');
  const login=await auth('/token?grant_type=password',{email:operator.email,password:operator.password});
  check(login.status===200 && login.body.user?.id===operator.id,'Isolated operator Auth');
  const reports=()=>rest('rpc/office_v1',login.body.access_token,{section:'reports'});
  const report=await reports();
  check(report.status===200 && report.body.metrics?.Profiles>=2 && Array.isArray(report.body.rows),'Operator report');
  const supportRequest={section:'support',command:{action:'Create',topic:'Technical problem',
    requestId:randomUUID(),subject:'Disposable operator revocation check'}};
  const support=()=>rest('rpc/office_v1',login.body.access_token,supportRequest);
  const opened=await support();
  check(opened.status===200 && opened.body.saved===true,'Active operator case creation');
  const totals=await reports();
  check(totals.body.metrics['Unresolved cases']===report.body.metrics['Unresolved cases']+1,
    'Report reconciles case count');
  const revoked=await admin.from('profiles').update({is_active:false}).eq('id',operator.id).select('is_active').single();
  check(revoked.data?.is_active===false && (await reports()).status===403,'Inactive operator denied');
  supportRequest.command.requestId=randomUUID();
  check((await support()).status===403,'Inactive operator cannot open another case');
  console.log('PASS support case increments report total and deactivation denies new case');
  console.log('PASS Scholar denied reports, active operator allowed, deactivation denied same session');
  // Return to the original CI Auth process. No restoration of the old password.
  const rollback=await client('ANON_KEY').auth.signInWithPassword({email:scholar.email,password});
  check(rollback.data.user?.id===scholar.id,'Original Auth after switch');
  await feed(rollback.data.session.access_token,true,'original Auth process accepts recovered account and preserves record');
  await feed(scholar.token,false,'return to original process does not restore retired session');
}
verify().then(()=>process.exit(0)).catch(error=>{
  console.error('Auth compatibility stopped:',error instanceof TestFailure?error.message:'Unexpected runtime error');
  process.exit(1);
});
