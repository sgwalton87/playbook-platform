import test from 'node:test';
import assert from 'node:assert/strict';
import {accountLoginPage,accountRequestPage,publicDocument,validKind} from '../../lib/book-correspondence/account-views.mjs';
for(const k of ['contributor','institution','referral']){
 test(k+' uses existing Playbook sign-in; no mail transport',()=>{
  const h=accountLoginPage(k);assert.match(h,/Sign in/);assert(!h.includes('mailto:'));assert(h.includes('target="_blank"'));assert(!accountLoginPage(k,{closed:true}).includes('Sign in</a>'));
 });
 test(k+' renders owner history safely',()=>{
  const h=accountRequestPage(k,{entries:[{id:'fictional',kind:k,status:'in_review',organization:'<script>alert(1)</script>',createdAt:'2027-01-01'}]});
  assert(h.includes('Record request'));assert(h.includes('in review'));assert(h.includes('&lt;script&gt;'));assert(!h.includes('mailto:'));assert(!h.includes('type="email"'));
  if(k==='institution'){assert(h.includes('organizationKind'));assert(h.includes('PB-02_School_Team_Program_Overview_v1_2.pdf'));assert(h.includes('PB-03_App_Registration_Access_Guide_v1_2.pdf'))}
  if(k==='referral'){assert(h.includes('referralPermission'));assert(h.includes('referralName'))}
 });
}
test('unrecognized resources cannot redirect',()=>assert.equal(publicDocument('../../secret'),null));
test('unrecognized request kind cannot inject HTML',()=>assert.equal(validKind('<script>'),'contributor'));
test('staff link only for staff',()=>{assert(!accountRequestPage('institution').includes('Open private staff queue'));assert(accountRequestPage('institution',{staff:true}).includes('Open private staff queue'))});
