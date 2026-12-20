// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { reconcileErasure } from "./erasure-reconciliation.mjs";
const scope = {caseId:"request", subjectId:"fiction", approvalId:"revision1"};
const items = ["access","content","shared","processors","backups","identity"].map(group=>({group,ref:group}));
const plan = {...scope,items};
const receipts = items.map(({ref})=>({...scope,ref,proof:"proof-"+ref,readback:true,result:ref==="access"?"revoked":"removed"}));
const check = rows=>reconcileErasure(plan,rows,100);
test("complete evidence permits review only",()=>assert.equal(check(receipts),"ready-for-review"));
test("incomplete or duplicate evidence holds",()=>{
  assert.equal(check(receipts.slice(1)),"hold");
  assert.equal(check([...receipts,receipts[0]]),"hold");
  assert.equal(reconcileErasure({...plan,items:items.slice(1)},receipts.slice(1)),"hold");
});
for (const [key,value] of Object.entries({subjectId:"other",caseId:"other",approvalId:"old",ref:"other",
  proof:receipts[0].proof,readback:false,result:"archived"})) {
  test("hold invalid "+key,()=>assert.equal(check(receipts.map((r,i)=>i===1?{...r,[key]:value}:r)),"hold"));
}
test("limited exceptions stay open, expired or excessive restrictions hold",()=>{
  for (const reviewAt of [99,101,4e9]) {
    const rows=receipts.map((r,i)=>i===2?{...r,result:"restricted",basis:"duty",owner:"controller",releaseCondition:"caseClosed",reviewAt}:r);
    assert.equal(check(rows),reviewAt===101?"exceptions-open":"hold");
  }
});
