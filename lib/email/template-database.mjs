import {DatabaseSync} from 'node:sqlite';
import {templates} from './catalog.mjs';
export function createCatalog(path){
 const db=new DatabaseSync(path);
 db.exec(`CREATE TABLE IF NOT EXISTS templates(
 event TEXT,version INTEGER,category TEXT NOT NULL,audience TEXT NOT NULL,
 reply_to_key TEXT NOT NULL,subject TEXT NOT NULL,headline TEXT NOT NULL,
 body TEXT NOT NULL,next_step TEXT NOT NULL,required_check TEXT NOT NULL,
 status TEXT CHECK(status='draft') NOT NULL,PRIMARY KEY(event,version)
 ) STRICT;`);
 const insert=db.prepare('INSERT OR IGNORE INTO templates VALUES(?,?,?,?,?,?,?,?,?,?,?)');
 for(const t of templates){
  const row=[t.event,t.version,t.category,t.audience,t.replyToType,t.subject,t.headline,t.body,t.next,t.guard,t.status];
  insert.run(...row);
  const stored=db.prepare('SELECT * FROM templates WHERE event=? AND version=?').get(t.event,t.version);
  if(JSON.stringify(Object.values(stored))!==JSON.stringify(row))throw Error('Bump template version before editing');
 }
 return db
}
