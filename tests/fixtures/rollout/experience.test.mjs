import {it,expect} from 'vitest';
import {eventBook,seats} from './event-state.mjs';
import {simulate} from './life.mjs';
import {delivery} from './delivery.mjs';
import {rehearsalQueue,sampleRows} from './partnerships.mjs';

it('restores a mistaken simulation while preserving the history and imported opt-outs',()=>{
 const q=rehearsalQueue(),id=sampleRows[0].id,row=q.rows.get(id),previous=row.next;
 q.touch(id,row.owner,'opt out','a');
 expect(()=>q.undo(id,'another owner','b')).toThrow();
 q.undo(id,row.owner,'c');
 expect(row.next).toBe(previous);
 expect(q.history.slice(-2).map(h=>h.outcome)).toEqual(['opt out','Undo simulated opt-out']);
 q.touch(id,row.owner,'opt out','d');
 q.preview([{...sampleRows[0],stop:true}]);
 expect(()=>q.undo(id,row.owner,'e')).toThrow();
 expect(row.stop).toBe(true)
});
it('deduplicates arrivals, supports walk-ins and requires a fresh roster review',()=>{
 const b=eventBook(),[s,t]=seats;
 b.change(s,'register',true);b.change(s,'register',true);
 expect(()=>b.change(s,'Plan created')).toThrow();
 b.change(s,'attend');b.change(s,'attend');b.change(t,'attend');
 expect(b.read().rows).toHaveLength(2);
 expect(b.read().rows[1].registered).toBeNull();
 expect(()=>b.approve(3,'Practice reviewer B')).toThrow();
 b.change(s,'Plan created');b.change(t,'No next step');
 expect(()=>b.approve(5,'author')).toThrow();
 b.approve(5,'Practice reviewer B');b.change(s,'withdraw');
 expect(b.read().reviewed).toBeNull();
 expect(()=>b.approve(5,'Practice reviewer B')).toThrow();
 expect(b.read().rows[0].consent).toBe(false);
});
it('pauses report release on attachment changes and preserves missing evidence holds',()=>{
 const report=delivery();report.attach();
 expect(report.read(true).rows).toBeUndefined();
 report.approve();expect(report.read(true).stamp.revision).toBe(2);
 expect(report.read(false).stamp).toBeUndefined();
 report.revise(null);report.attach();expect(()=>report.approve()).toThrow();
});
it('changes take-home after training and charges education and shocks only once',()=>{
 const example=['Career',12,1000,2000,500,100];
 const result=simulate(example,90000,2,2500);
 expect(result.left).toBe(107500);
 expect(result.series[0]).toBe(77500);
 expect(result.total).toBe(1397500);
 expect(simulate(['Career',0,0,500,0,200],60000,1,0).net).toBe(0)
});
