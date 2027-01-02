import {enabled,html,fields,connection,command,rows,type AccountConnection} from "@/lib/book-correspondence/server";
import {workspacePage,unavailablePage} from "@/lib/book-correspondence/views.mjs";
import {accountLoginPage} from "@/lib/book-correspondence/account-views.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
async function workspace(conn:AccountConnection,notice="",error=""){
 return workspacePage({entries:await rows(conn,"my_revisions"),permissions:await rows(conn,"my_permissions"),notice,error});
}
export async function GET(req:Request){
 if(!enabled(req))return html(accountLoginPage("contributor",{closed:true}),503);
 try{const conn=await connection();if(!conn)return html(accountLoginPage("contributor"));if(!conn.open)return html(accountLoginPage("contributor",{closed:true}),503);return html(await workspace(conn));}
 catch{return html(unavailablePage({message:"Unable to load your private workspace. Sign in again."}),503);}
}
export async function POST(req:Request){
 if(!enabled(req))return html(accountLoginPage("contributor",{closed:true}),503);
 try{
  const conn=await connection();if(!conn)return html(accountLoginPage("contributor",{error:"Verified active account required."}),401);if(!conn.open)return html(accountLoginPage("contributor",{closed:true}),503);
  try{
   const f=await fields(req,100000);
   const op=f.action==="submit"?"submit":f.action==="permission-decision"?"permission_decision":"author_decision";
   await command(conn,op,f);
   return html(await workspace(conn,"Your action was recorded in your private workspace."));
  }catch{return html(await workspace(conn,"","Unable to confirm the action. Review the exact saved revision and required fields before trying again."),400);}
 }catch{return html(unavailablePage({message:"Unable to load your private workspace. Sign in again."}),503);}
}
