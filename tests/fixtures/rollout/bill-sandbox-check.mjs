import assert from 'node:assert/strict';
import {checkSandbox} from './bill-sandbox.mjs';
const config={environment:'sandbox',signInHost:'login.stage.us.bill.com',scope:'Accounting data access',
 seller:'Playbook Series Inc.',approvedOrganization:'SIM-NONPROFIT-AR',organization:'SIM-NONPROFIT-AR',
 noAddedCost:true,approvedForTest:true};
const fake={environment:'sandbox',organization:config.organization,clientId:'simulated',clientSecret:'dummy+&='};
let calls=0,reads=0;
const read=()=>{reads++;return fake};
const mock=async (url,options)=>{
 calls++;
 assert.equal(url,'https://auth.stage.bill.com/authx/token');
 assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
 assert.equal(new URLSearchParams(options.body).get('client_secret'),fake.clientSecret);
 return {status:200,json:async()=>({token_type:'Bearer',access_token:'synthetic',expires_in:3600})}
};
for(const patch of [{scope:'Full access'},{environment:'trial'},{environment:'production'},{scope:'Full access to my BILL org(s)'},
 {organization:'other'},{signInHost:'login.bill.com'},{noAddedCost:false},{approvedForTest:false}]){
 assert.equal((await checkSandbox({...config,...patch},read,mock)).status,'held');
}
assert.equal(reads,0);
assert.equal((await checkSandbox(config,()=>({...fake,environment:'production'}),mock)).status,'held');
assert.equal(calls,0);
assert.deepEqual(await checkSandbox(config,read,mock),{status:'authenticated',expiresIn:3600});
assert.equal(calls,1);
for(const transport of [()=>({status:302}),()=>({status:401}),()=>({status:200,json:()=>({})}),()=>{throw Error(fake.clientSecret)}]){
 assert.deepEqual(await checkSandbox(config,read,transport),{status:'unverified'});
}
console.log('PASS mock BILL OAuth only, trial and production blocked before secret read, no redirects, no token or exception disclosure');
