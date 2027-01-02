import {enabled,html,fields,connection,command,rows,type AccountConnection} from "@/lib/book-correspondence/server";
import {staffPage,unavailablePage} from "@/lib/book-correspondence/views.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
async function queue(conn:AccountConnection,notice=""){
 return staffPage({requests:await rows(conn,"staff_requests"),entries:await rows(conn,"staff_revisions"),permissions:await rows(conn,"staff_permissions"),notice});
}
const denied=()=>html(unavailablePage({message:"Authorized active Playbook staff account required."}),403);
export async function GET(req:Request){
 if(!enabled(req))return html(unavailablePage(),503);
 try{const conn=await connection();if(!conn?.staff)return denied();if(!conn.open)return html(unavailablePage(),503);return html(await queue(conn));}
 catch{return html(unavailablePage({message:"Unable to load the private correspondence queue."}),503);}
}
export async function POST(req:Request){
 if(!enabled(req))return html(unavailablePage(),503);
 try{const conn=await connection();if(!conn?.staff)return denied();if(!conn.open)return html(unavailablePage(),503);
 const f=await fields(req,100000);await command(conn,f.type==="permission"?"request_permission":"staff_review",f);
 return html(await queue(conn,"Review decision recorded."));}
 catch{return html(unavailablePage({message:"Review could not be confirmed. Refresh the queue and verify the current state."}),409);}
}
