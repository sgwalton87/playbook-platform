import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {makePdf} from '../../../lib/playbook-record/print.tsx';
import {createCatalog} from '../../../lib/email/template-database.mjs';
import {runYearEnd} from '../../../lib/email/annual-job.mjs';

const db=createCatalog(':memory:'),out=process.argv[2];
import {contacts,entries,receipt} from './annual-fixture.mjs';
const run=(asOf,changes={})=>runYearEnd({db,contacts,entries,asOf,year:2026,makePdf,...changes});
assert((await run('2026-12-29')).every(r=>r.status==='held for review'));
const initial=await run('2026-12-30');
assert.deepEqual(initial.map(r=>r.status),['test inbox','held for review','held for review','test inbox']);
assert.equal((await run('2026-12-30'))[0].status,'already recorded');
assert.equal((await run('2027-01-01'))[0].revision,2);
assert.equal((await run('2027-01-02'))[0].status,'already recorded');
assert.equal((await run('2027-01-02',{entries:[...entries,entries[0]]}))[0].status,'held for review');
assert.equal((await run('2027-01-02',{entries:[...entries,{...receipt,id:'hold',day:'2026-01-01',reconciled:false}]}))[0].status,'held for review');
const rows=db.prepare('SELECT * FROM statement_inbox WHERE scope=? ORDER BY revision').all(JSON.stringify(['test','host','contact-A']));
assert.equal(rows.length,2);
for(const [i,row] of rows.entries()){
 const message=JSON.parse(row.message);
 assert(message.text.includes(i?'$425.00':'$400.00'));
 assert(!message.text.includes('999.99'));
 writeFileSync(join(out,row.filename),row.pdf);
 writeFileSync(join(out,'statement-'+row.revision+'.txt'),message.text)
}
console.log('PASS two payers, consent and role holds, early-run hold, December 30, year close, duplicate prevention, refund, late payment, PDF attachments, unsettled items and cross-tenant isolation');
db.close()
