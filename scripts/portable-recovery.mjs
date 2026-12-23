import {ownerQuery,reconcile} from './audits/export-reconciliation.mjs'
import {verifyGlobalLogout} from './audits/global-logout.mjs'
import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
assert.equal(url,'http://127.0.0.1:54321')
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted')
assert.equal(process.env.GITHUB_JOB,'two-learners')
assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),process.env.GITHUB_SHA)
const admin=createClient(url,process.env.M16_ADMIN,{auth:{persistSession:false,autoRefreshToken:false}})
const sql=q=>execFileSync('psql',['postgresql://postgres:postgres@127.0.0.1:54322/postgres','-XAt','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim()
function data({data,error}){if(error)throw Error(error.message);return data}
async function login({email,password,id}){
 const jar=new Map()
 const client=createServerClient(url,key,{cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:cs=>cs.forEach(c=>jar.set(c.name,c.value))}})
 const session=data(await client.auth.signInWithPassword({email,password}))
 assert.equal(data(await client.auth.getUser()).user.id,id)
 return {client,id,headers:{cookie:Array.from(jar,([k,v])=>k+'='+v).join('; ')}}
}
async function setup(label){
 const email='m16'+randomUUID()+'@example.com',password=randomUUID()+'A!4'
 const {user:{id}}=data(await admin.auth.admin.createUser({email,password,email_confirm:true}))
 assert.match(id,/^[a-f0-9-]{36}$/)
 sql(`insert into public.profiles(id,username,role,profile_mode,onboarding_completed,is_active,full_name)
 values('${id}','m16${label}','scholar','scholar',true,true,'Learner ${label}')
 on conflict(id) do update set role='scholar',profile_mode='scholar',onboarding_completed=true,is_active=true,full_name=excluded.full_name;
 insert into public.achievement_badges(id,user_id,badge_key,badge_name,description,source_type,source_id)
 values(gen_random_uuid(),'${id}','other','Keep${label}','Unrelated','fixture','m16');`)
 return {email,password,id}
}
const a=await setup('Alpha'),b=await setup('Beta')
const A=await login(a),B=await login(b)
assert.notEqual(A.id,B.id)
console.log('PASS two independent password sign-ins and authenticated user checks')

const other=await login(a)
const root='http://127.0.0.1:3000/api/'
let failures=0
async function test(title,run){try{await run();console.log('PASS',title)}catch(e){console.error('FAIL',title,e.message.slice(0,110));failures++}}
for(const path of ['record/export','record/learning']) await test(path+' owner JSON',async()=>{
 for(const u of [A,other,B]){
 const peer=u===B?a:b
 const get=(headers,owner)=>fetch(root+path,{headers:{...headers,'x-record-owner':owner}})
 assert.equal((await get({},u.id)).status,401)
 assert.equal((await get(u.headers,peer.id)).status,403)
 const res=await get(u.headers,u.id)
 assert.equal(res.status,200)
 assert.match(res.headers.get('cache-control'),/no-store/)
 const body=await res.text()
 const presence=sql("select to_regclass('public.student_activities') is not null")
 assert.ok(presence==='t'||presence==='f')
 const expected=JSON.parse(sql(ownerQuery(u.id,presence==='t')))
 reconcile(path,JSON.parse(body),expected)
 assert.ok(body.includes(u===B?'KeepBeta':'KeepAlpha'))
 assert.ok(!body.includes(u===B?'KeepAlpha':'KeepBeta'))
 }
})
for(const path of ['record/export','record/transcript']) await test(path+' PDF preview and file',async()=>{
 for(const u of [A,other,B]){
 const send=(headers,id,mode)=>{const body=new FormData();body.set('owner',id);body.set('mode',mode);return fetch(root+path,{method:'POST',headers,body})}
 assert.equal((await send({},u.id,'inline')).status,401)
 assert.equal((await send(u.headers,u===B?a.id:b.id,'attachment')).status,403)
 for(const mode of ['inline','attachment']){
 const r=await send(u.headers,u.id,mode)
 assert.equal(r.status,200)
 assert.ok(r.headers.get('content-disposition').startsWith(mode))
 assert.match(r.headers.get('cache-control'),/no-store/)
 const txt=execFileSync('pdftotext',['-','-'],{input:Buffer.from(await r.arrayBuffer())}).toString()
 assert.ok(txt.includes(u===B?'Beta':'Alpha'),'owner name')
 assert.ok(!txt.includes(u===B?'Alpha':'Beta'),'peer omitted')
 }
 }
})
await test('NIL toolkit create, anonymous read, other session revoke',async()=>{
 const r=await fetch(root+'portfolio/shares',{method:'POST',headers:{...A.headers,'content-type':'application/json'},body:JSON.stringify({targetUse:'nil',packet:{include_media_summary:true},expiresAt:new Date(Date.now()+86400000).toISOString()})})
 const result=await r.json()
 if(r.status!==201)throw Error('status '+r.status+' '+result.error)
 const args={requested_share_id:result.share.share_id}
 const anon=createClient(url,key,{auth:{persistSession:false}})
 async function resolve(){return data(await anon.rpc('resolve_portfolio_share',args)).length}
 assert.equal(await resolve(),1)
 await B.client.rpc('revoke_portfolio_share',args)
 assert.equal(await resolve(),1)
 data(await other.client.rpc('revoke_portfolio_share',args))
 assert.equal(await resolve(),0)
})
await test('isolated global logout removes both owner sessions and preserves peer and profiles',async()=>{
 await verifyGlobalLogout({owner:a.id,peer:b.id,client:other.client,peerClient:B.client,query:sql})
})
await test('signed out private export',async()=>{
 assert.equal((await fetch(root+'record/export',{headers:{},redirect:'error'})).status,401)
})
await test('learner recovery token single use and re-login',async()=>{
 const recovery=createClient(url,key,{auth:{persistSession:false}})
 const {properties}=data(await admin.auth.admin.generateLink({type:'recovery',email:b.email}))
 const args={token_hash:properties.hashed_token,type:'recovery'}
 const auth=data(await recovery.auth.verifyOtp(args))
 assert.equal(auth.user.id,b.id)
 assert.equal(auth.user.role,'authenticated')
 const password=randomUUID()+'A!4'
 data(await recovery.auth.updateUser({password}))
 assert.ok((await recovery.auth.verifyOtp(args)).error)
 data(await recovery.auth.signOut())
 assert.equal((await login({...b,password})).id,b.id)
})
assert.equal(failures,0)
