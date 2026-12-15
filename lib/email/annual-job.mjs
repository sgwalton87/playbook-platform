import {createHash} from 'node:crypto';
import {statement,composeStatement} from './annual.mjs';

// Internal test inbox only. This function has no network adapter.
export async function runYearEnd({db,contacts,entries,asOf,year,makePdf}){
 db.exec(`CREATE TABLE IF NOT EXISTS statement_inbox(
 scope TEXT, year INTEGER, revision INTEGER, through_day TEXT, digest TEXT, message TEXT,
 filename TEXT, pdf BLOB, PRIMARY KEY(scope,year,revision)
 ) STRICT`);
 const results=[];
 for(const contact of contacts){
  try{
   const record=statement({contact,entries,year,asOf});
   const scope=JSON.stringify([contact.tenant,contact.payer,contact.id]);
   const query=db.prepare('SELECT revision,through_day,digest FROM statement_inbox WHERE scope=? AND year=? ORDER BY revision DESC LIMIT 1');
   const prior=query.get(scope,year);
   if(!record){
    results.push({id:contact.id,status:prior?'hold for withdrawn data':'no activity'});continue
   }
   if(prior&&record.through<prior.through_day)throw Error('Stale period');
   const digest=createHash('sha256').update(JSON.stringify(record.sections)).digest('hex');
   if(prior?.digest===digest){results.push({id:contact.id,status:'already recorded'});continue}
   const revision=(prior?.revision??0)+1;
   const message=composeStatement(record,revision);
   const pdf=await makePdf('Workshop statement',record.sections,'Accounting copy   /   Revision '+revision+'   /   Not a tax receipt');
   const bytes=Buffer.from(await pdf.arrayBuffer());
   if(bytes.subarray(0,5).toString()!=='%PDF-'||contact.authorized!==true||contact.scope!=='billing'||scope!==JSON.stringify([contact.tenant,contact.payer,contact.id])||JSON.stringify(statement({contact,entries,year,asOf})?.sections)!==JSON.stringify(record.sections))throw Error('Recheck before release');
   const filename='Playbook-'+year+'-statement-r'+revision+'.pdf';
   db.prepare('INSERT INTO statement_inbox VALUES(?,?,?,?,?,?,?,?)').run(scope,year,revision,record.through,digest,JSON.stringify(message),filename,bytes);
   results.push({id:contact.id,status:'test inbox',revision,filename})
  }catch{results.push({id:contact?.id,status:'held for review'})}
 }
 return results
}
