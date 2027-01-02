import {enabled,html,fields,connection,command,record,rows} from "@/lib/book-correspondence/server";
import {accountLoginPage,accountRequestPage,validKind,ACCOUNT_KINDS} from "@/lib/book-correspondence/account-views.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 const kind=validKind(new URL(req.url).searchParams.get("kind")??"contributor");
 if(!enabled(req))return html(accountLoginPage(kind,{closed:true}),503);
 try{
  const conn=await connection();
  if(!conn)return html(accountLoginPage(kind));
  if(!conn.open)return html(accountLoginPage(kind,{closed:true}),503);
  return html(accountRequestPage(kind,{entries:await rows(conn,"my_requests"),staff:conn.staff}));
 }catch{return html(accountLoginPage(kind,{error:"Please sign in to your verified active Playbook account and try again."}),503);}
}
export async function POST(req:Request){
 let kind="contributor";
 if(!enabled(req))return html(accountLoginPage(kind,{closed:true}),503);
 try{
  const f=await fields(req,8192);kind=validKind(f.kind);
  if(!ACCOUNT_KINDS.includes(f.kind))return html(accountLoginPage(kind,{error:"Choose an open request category."}),400);
  const conn=await connection();
  if(!conn)return html(accountLoginPage(kind,{error:"Sign in with your verified active account."}),401);
  if(!conn.open)return html(accountLoginPage(kind,{closed:true}),503);
  try{
   const receipt=record(await command(conn,"receive",f));
   return html(accountRequestPage(kind,{receipt,entries:await rows(conn,"my_requests"),staff:conn.staff}));
  }catch{return html(accountRequestPage(kind,{entries:await rows(conn,"my_requests").catch(()=>[]),staff:conn.staff,error:"Check the required confirmations and fields. If your request was already recorded, it appears below."}),400);}
 }catch{return html(accountLoginPage(kind,{error:"Unable to read the request. Try again from this page."}),400);}
}
