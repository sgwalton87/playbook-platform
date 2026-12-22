// Only synthetic storage objects under a new bucket. Never delete Auth users.
import {createClient} from '@supabase/supabase-js'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {reconcileErasure} from './audits/erasure-reconciliation.mjs'
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,'http://127.0.0.1:54321')
const client=createClient('http://127.0.0.1:54321',process.env.M16_ADMIN,{auth:{persistSession:false}})
const bucket='m09-'+randomUUID()
function check({data,error}) {if(error)throw Error(error.message);return data}
check(await client.storage.createBucket(bucket,{public:false}))
const objects=client.storage.from(bucket)
const scope={caseId:randomUUID(),subjectId:randomUUID(),approvalId:'isolated-v1'}
const control=randomUUID()
const groups=['access','content','shared','processors','backups','identity']
const plan={...scope,items:groups.map(group=>({ref:group,group}))}
const files=async id=>check(await objects.list(id)).map(o=>o.name).sort()
const key=(id,name)=>id+'/'+name
for(const id of [control,scope.subjectId])for(const g of groups)
 check(await objects.upload(key(id,g),Buffer.from('synthetic '+id+' '+g)))
const stale=check(await objects.download(key(scope.subjectId,'backups')))
const suppressed=new Set()
async function restore(id,blob){
 if(suppressed.has(id))return false
 check(await objects.upload(key(id,'content'),blob))
 return true
}
async function exercise(){
 const receipts=[]
 suppressed.add(scope.subjectId)
 for(const ref of groups){
   if(ref==='identity')assert.deepEqual((await files(scope.subjectId)).filter(s=>s!==ref),[])
   if((await files(scope.subjectId)).includes(ref))
     check(await objects.remove([key(scope.subjectId,ref)]))
   const readback=!(await files(scope.subjectId)).includes(ref)
   assert.ok(readback)
   receipts.push({...scope,ref,readback,result:ref==='access'?'revoked':'removed',proof:randomUUID()})
   assert.deepEqual(await files(control),[...groups].sort())
 }
 for(const missing of groups)
   assert.equal(reconcileErasure(plan,receipts.filter(r=>r.ref!==missing)),'hold')
 assert.equal(reconcileErasure(plan,receipts),'ready-for-review')
 assert.equal(await restore(scope.subjectId,stale),false)
 assert.deepEqual(await files(scope.subjectId),[])
}
await exercise()
await exercise()
console.log('PASS synthetic storage removal, retry, peer control, missing receipts and simulated restore suppression')
check(await client.storage.emptyBucket(bucket))
check(await client.storage.deleteBucket(bucket))
