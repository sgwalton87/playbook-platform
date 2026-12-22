import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
assert.equal(url,'http://127.0.0.1:54321')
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
sql("insert into public.learning_courses(slug,title,description,pillar,certificate_name,status) values('m16-course','Fixture','Isolated','Learning','M16Proof','published'); insert into public.learning_modules(course_slug,module_key,position,title,summary,content) values('m16-course','last',1,'Finish','Fixture','Fixture')")
const args=sql("select array_to_string(proargnames[1:3],',') from pg_proc where proname='complete_learning_module' and pronargs=3 and pronamespace='public'::regnamespace").split(',')
assert.equal(args.length,3)
for(const u of [A,B]){
 const res=data(await u.client.rpc('complete_learning_module',{[args[0]]:'m16-course',[args[1]]:'last',[args[2]]:null}))
 u.credential=res[0].credential_id
 assert.match(u.credential,/^[a-f0-9-]{36}$/)
}
assert.notEqual(A.credential,B.credential)
const failures=[]
const endpoint='http://127.0.0.1:3000/api/record/export'
async function check(u,peer,expected,label){
 for(const table of ['learning_credentials','resume_learning_proof']){
 const ids=data(await u.client.from(table).select('id').eq('course_slug','m16-course')).map(r=>r.id)
 assert.deepEqual(ids,expected?[u.credential]:[],table)
 assert.equal(data(await u.client.from(table).select('id').eq('id',peer.credential)).length,0)
 }
 assert.equal(data(await u.client.from('achievement_badges').select('id').eq('source_id','m16-course')).length,Number(expected))
 const resume=owner=>fetch(endpoint,{headers:{...u.headers,'x-record-owner':owner,'x-record-purpose':'resume'},redirect:'manual'})
 assert.equal((await resume(peer.id)).status,403)
 const r=await resume(u.id)
 assert.equal(r.status,200,'resume')
 assert.deepEqual((await r.json()).credentials.map(x=>x.sourceId),expected?[u.credential]:[])
 console.log('PASS',label,'credential, badge, résumé and cross-account checks')
 try {
 const form=new FormData();form.set('mode','inline');form.set('owner',u.id)
 const pdf=await fetch(endpoint,{method:'POST',headers:u.headers,body:form,redirect:'manual'})
 assert.equal(pdf.status,200,'PDF')
 assert.match(pdf.headers.get('content-type'),/application\/pdf/)
 const s=execFileSync('pdftotext',['-','-'],{input:Buffer.from(await pdf.arrayBuffer())}).toString().replace(/\s/g,'')
 assert.ok(s.includes(u.id===a.id?'KeepAlpha':'KeepBeta'),'own badge')
 assert.ok(!s.includes(u.id===a.id?'KeepBeta':'KeepAlpha'),'private badge')
 assert.equal(s.includes('M16Proof'),expected,'PDF proof visibility')
 console.log('PASS',label,'PDF text and unrelated badge')
 } catch(e){failures.push(label);console.error('PDF failure',label,e.message)}
}
const balances=()=>sql("select id,coin_balance,xp from public.profiles where id in ('"+a.id+"','"+b.id+"') order by id")
const baseline=balances()
await check(A,B,true,'A before')
await check(B,A,true,'B before')
const update=await A.client.from('learning_credentials').update({revoked_at:new Date().toISOString()}).eq('id',A.credential).select('id')
assert.ok(update.error||!update.data.length)
assert.equal(sql("select count(*) from public.learning_credentials where revoked_at is not null and id='"+A.credential+"'"),'0')
sql("update public.learning_credentials set revoked_at=now() where id='"+A.credential+"' and user_id='"+a.id+"'")
await check(A,B,false,'A withdrawn')
await check(B,A,true,'B retained')
await check({...await login(a),credential:A.credential},B,false,'A fresh login')
assert.equal(balances(),baseline)
console.log('PASS unchanged rewards, learner cannot withdraw, fresh session confirms disposition')

assert.deepEqual(failures,[])
