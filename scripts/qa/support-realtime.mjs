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
const uid = async (role) => {
  const email = randomUUID()+'@example.com';
  const password = randomBytes(24).toString('hex')+'Aa1!';
  const result = await admin.auth.admin.createUser({ email, password, email_confirm:true });
  const id = result.data.user?.id;
  check(!result.error && /^[0-9a-f-]{36}$/.test(id), 'Local fixture creation');
  const profile = await admin.from('profiles').upsert({id,role,username:'qa'+id.slice(0,8)});
  check(!profile.error, 'Local fixture profile');
  if (role === 'scholar') return {id};
  const api = client('ANON_KEY');
  const login = await api.auth.signInWithPassword({email,password});
  check(!login.error && login.data.user?.id === id, 'Isolated supporter sign-in');
  await api.realtime.setAuth(login.data.session.access_token);
  return {id,api,events:[],email};
};
const table = 'support_context_invalidations';
const subscribe = async user => {
  // No client-side filter. Server RLS must isolate the two streams.
  const channel = user.api.channel('signals-'+randomUUID()).on('postgres_changes',
    {event:'*',schema:'public',table}, event => user.events.push(event));
  await new Promise((resolve,reject) => {
    const timer = setTimeout(()=>reject(new TestFailure('Subscription deadline')),20000);
    // A joined socket can still be waiting for the change feed. Require both acknowledgments.
    let joined = false, listening = false;
    const finish = () => {
      if (joined && listening) {clearTimeout(timer);resolve();}
    };
    channel.on('system', {}, payload => {
      if (payload.extension !== 'postgres_changes') return;
      if (payload.status === 'ok') {
        listening = true;
        console.log('PostgreSQL change stream acknowledged');
        finish();
      } else {
        clearTimeout(timer);
        reject(new TestFailure('PostgreSQL subscription error'));
      }
    });
    channel.subscribe(state => {
      if (state === 'SUBSCRIBED') {joined=true;finish();}
      else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
        clearTimeout(timer);reject(new TestFailure('Subscription '+state));
      }
    });
  });
};
async function verify() {
  const scholar = await uid('scholar');
  const a = await uid('parent'), b = await uid('parent');
  await Promise.all([subscribe(a),subscribe(b)]);
  console.log('Two local supporters subscribed');
  for (const parent of [a,b]) {
    const id = randomUUID();
    const added = await admin.from('support_relationships').insert({
      id,scholar_id:scholar.id,supporter_id:parent.id,supporter_email:parent.email,
      relationship:'parent_guardian',status:'active'
    });
    check(!added.error, 'Local relationship activation');
    const removed = await admin.from('support_relationships').update({status:'removed'}).eq('id',id).select('status').single();
    check(removed.data?.status === 'removed', 'Local relationship revocation');
  }
  for (const parent of [a,b]) {
    const snapshot = await parent.api.from(table).select('revision');
    check(snapshot.data?.length===1 && snapshot.data[0].revision===2,'Persisted signal before delivery');
  }
  console.log('Both supporters can read exactly one revision 2 signal');
  for (let i=0;i<100 && (a.events.length<2 || b.events.length<2);i++) await delay(200);
  await delay(1000);
  console.log('Isolated event counts',a.events.length,b.events.length);
  for (const parent of [a,b]) {
    check(parent.events.length===2, 'Unexpected delivery count '+parent.events.length);
    for (const [i,event] of parent.events.entries()) {
      check(event.eventType===(i===0?'INSERT':'UPDATE') && event.new.revision===i+1 &&
        event.new.supporter_id===parent.id && event.new.id===parent.events[0].new.id,
        'Misrouted or stale signal');
      check(Object.keys(event.new).sort().join(',')==='id,revision,supporter_id' &&
        Object.keys(event.old??{}).every(k=>k==='id'), 'Unexpected signal fields');
    }
    const rows = await parent.api.from(table).select('*');
    check(rows.data?.length===1 && rows.data[0].supporter_id===parent.id &&
      rows.data[0].revision===2,'Wrong persisted revision');
    await parent.api.removeAllChannels();
    check(!(await parent.api.auth.signOut()).error,'Local sign-out');
    const signedOut = await parent.api.from(table).select('*');
    check(signedOut.status===401 || signedOut.status===403, 'Signed-out data access');
  }
  console.log('Realtime support PASS: two isolated streams, activation and revocation, minimal fields, signed-out denial.');
}
verify().then(()=>process.exit(0)).catch(error=>{
  console.error('Realtime QA stopped:',error instanceof TestFailure ? error.message : 'Unexpected runtime error');
  process.exit(1);
});
