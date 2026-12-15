import {expect,it} from 'vitest';
import {offerBook,summary,cents,price} from './offers.mjs';

const invite={org:'Workshop host',title:'College',date:'2027-06-03',count:2,target:'9999'};
it('accepts custom cents and distinguishes a series from a rate',()=>{
 expect(price('rate','143.27',2).total).toBe(28654);
 expect(price('honorarium','143.27',2).total).toBe(14327);
 expect(cents('0.01')).toBe(1);
 for(const bad of ['','-5','0','0.001','1e2','10000000000000000000'])expect(()=>cents(bad)).toThrow();
});
it('keeps the target private and prevents repeated decisions or billing',()=>{
 const book=offerBook(),id=book.invite(invite);
 expect(book.partner(id)).not.toHaveProperty('target');
 expect(()=>book.invite(invite)).toThrow();
 book.propose(id,'rate','150');
 expect(()=>book.propose(id,'rate','200')).toThrow();
 book.decide(id,'Declined');
 expect(()=>book.decide(id,'Approved')).toThrow();
 expect(()=>book.draft(id)).toThrow();
 const row=book.list()[0];
 expect(row.invitation+row.reply).not.toMatch(/9,?999/);
});
it('tracks repeat hosts, elapsed time, partial receipts and the first year boundary',()=>{
 let now=new Date('2027-01-01');
 const book=offerBook(()=>now);
 for(const title of ['Math','Science']){
  const id=book.invite({...invite,title});
  now=new Date(+now+86400000);
  book.propose(id,'rate','150');book.decide(id,'Approved');book.draft(id);book.complete(id);
  expect(()=>book.complete(id)).toThrow();
  const row=book.list().find(r=>r.id===id);
  expect(row.thanks).toContain('Thank you');
  expect(row.receipt+row.reply+row.thanks).not.toMatch(/150|300|9999/);
  book.issue(id);
  expect(()=>book.receive(id,'301')).toThrow();
  book.receive(id,'100');
  now=new Date(+now+2*86400000);
  book.receive(id,'200');
  expect(()=>book.receive(id,'1')).toThrow();
 }
 expect(summary(book.list())[0]).toMatchObject({approved:2,received:60000,payments:4,waits:[86400000,86400000],collection:[172800000,172800000]});
 now=new Date('2028-01-01');
 expect(()=>book.invite(invite)).toThrow(/Year one/);
});
