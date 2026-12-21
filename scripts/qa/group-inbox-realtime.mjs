// Run only on the ephemeral Actions database, after the ordered upgrade.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

const db = process.env.LOCAL_DATABASE_URL;
class TestFailure extends Error {}
const check = (ok, label) => { if (!ok) throw new TestFailure(label); };
check(process.env.GITHUB_ACTIONS === 'true' &&
  process.env.GITHUB_REF === 'refs/heads/qa/group-inbox-dec20' &&
  /^postgresql:\/\/postgres:postgres@127\.0\.0\.1:54322\/postgres$/.test(db), 'Disposable CI only');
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

  const api = client('ANON_KEY');
  const login = await api.auth.signInWithPassword({email,password});
  check(!login.error && login.data.user?.id === id, 'Isolated group member sign-in');
  await api.realtime.setAuth(login.data.session.access_token);
  return {id,api,events:[]};
};
const table = 'group_inbox_invalidations';
const subscribe = async user => {
  // No client-side filter. Server RLS must isolate the three streams.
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
  const members = await Promise.all([uid('scholar'),uid('scholar'),uid('scholar')]);
  const [a,b,control] = members;
  await Promise.all(members.map(subscribe));
  const group_id = randomUUID();
  const group = await admin.from('groups').insert({id:group_id,creator_id:a.id,name:'Local cohort',is_private:true});
  check(!group.error,'Local group creation');
  const join = async users => {
    const added = await admin.from('group_members').insert(users.map(u=>({group_id,profile_id:u.id})));
    check(!added.error,'Local membership');
  };
  await join(members);
  for (const requested_blocked of [true,false]) {
    const result = await a.api.rpc('set_user_block',{requested_user_id:b.id,requested_blocked});
    check(!result.error && result.data===requested_blocked,'Block state transition');
  }
  const left = await admin.from('group_members').delete().eq('group_id',group_id).eq('profile_id',b.id);
  check(!left.error,'Local membership removal');
  await join([b]);
  const expected = new Map([[a,3],[b,5],[control,1]]);
  for (let i=0;i<120 && members.some(m=>m.events.length<expected.get(m));i++) await delay(200);
  await delay(1000);
  console.log('Group event counts',...members.map(m=>m.events.length));
  for (const [viewer,count] of expected) {
    check(viewer.events.length===count,'Incorrect event count');
    for (const [i,event] of viewer.events.entries()) {
      check(event.eventType===(i===0?'INSERT':'UPDATE') && event.new.revision===i+1 &&
        event.new.viewer_id===viewer.id,'Cross-viewer or stale signal');
      check(Object.keys(event.new).sort().join(',')==='revision,viewer_id' &&
        Object.keys(event.old??{}).every(k=>k==='viewer_id'),'Unexpected metadata');
    }
    const read = await viewer.api.from(table).select('*');
    check(read.data?.length===1 && read.data[0].viewer_id===viewer.id &&
      read.data[0].revision===count,'Unexpected persisted revision');
    await viewer.api.removeAllChannels();
    check(!(await viewer.api.auth.signOut()).error,'Local sign-out');
    const denied = await viewer.api.from(table).select('*');
    check([401,403].includes(denied.status),'Signed-out access');
  }
  console.log('PASS: isolated group membership, block, unblock, removal and rejoin signals');
}
verify().then(()=>process.exit(0)).catch(error=>{
  console.error('Group QA stopped:',error instanceof TestFailure ? error.message : 'Unexpected local error');
  process.exit(1);
});
