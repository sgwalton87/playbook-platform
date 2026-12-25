import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dollarsToCents,centsToDollars,quoteDollarAmounts,formatQuoteMoney} from '../../../../lib/institutional-contracts/quote-amounts.mjs';
const fixture={licenseCents:'50000',implementationCents:'7500.25',servicesCents:'0',discountCents:'5000.10',taxCents:'125.05'};
test('dollar input uses exact integer cents without rounding or implicit zero',()=>{
 for(const [input,cents] of [['50000',5000000],['0',0],['0.01',1],['1.2',120],['50000.50',5000050],['100000000.00',10000000000],['0.29',29]])assert.equal(dollarsToCents(input),cents);
 for(const invalid of ['',null,undefined,0,' 1.00','1.00 ','1,000.00','$1.00','1.001','1.','1e3','-1','+1','00.01','NaN','Infinity','100000000.01','999999999.99'])assert.equal(dollarsToCents(invalid),null);
 for(const n of [0,1,29,120,5000000,5000050,10000000000])assert.equal(dollarsToCents(centsToDollars(n)),n);
 for(const n of [-1,0.5,10000000001,'100'])assert.equal(centsToDollars(n),'');
});
test('all five explicit amounts, subtotal, discount and tax validate exact positive total',()=>{
 const r=quoteDollarAmounts(fixture);assert.deepEqual(r,{amounts:{licenseCents:5000000,implementationCents:750025,servicesCents:0,discountCents:500010,taxCents:12505},subtotalCents:5750025,totalCents:5262520});
 assert.equal(formatQuoteMoney(r.totalCents),'$52,625.20');
 for(const bad of [{...fixture,servicesCents:''},{...fixture,taxCents:'0.001'},{...fixture,discountCents:'99999'},{...fixture,licenseCents:'100000000'},{licenseCents:'0',implementationCents:'0',servicesCents:'0',discountCents:'0',taxCents:'0'}])assert.equal(quoteDollarAmounts(bad),null);
});
