import {createClient} from '@supabase/supabase-js'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const url=process.env.NEXT_PUBLIC_SUPABASE_URL
assert.equal(url,'http://127.0.0.1:54321')
const client=k=>createClient(url,k,{auth:{persistSession:false,autoRefreshToken:false}})
const admin=client(process.env.M16_ADMIN),learner=client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
const email='isolated-'+randomUUID()+'@example.com'
const password=randomUUID()+'T!5'
function checked(r){if(r.error)throw Error(r.error.code||r.error.message);return r.data}
function denied(r){
 assert.equal(r.error?.code,'weak_password')
 assert.ok(r.error.reasons?.includes('pwned'),'requires provider breach reason')
}
denied(await learner.auth.signUp({email,password:'Password123!'}))
console.log('PASS provider declined known breached signup')
checked(await admin.auth.admin.createUser({email,password,email_confirm:true}))
checked(await learner.auth.signInWithPassword({email,password}))
denied(await learner.auth.updateUser({password:'Password123!'}))
console.log('PASS provider declined known breached password update')
const good=randomUUID()+'T!5'
checked(await learner.auth.updateUser({password:good}))
checked(await learner.auth.signOut())
checked(await learner.auth.signInWithPassword({email,password:good}))
console.log('PASS fresh sign-in after unique password change')
