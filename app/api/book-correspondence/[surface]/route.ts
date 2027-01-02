import {enabled,connection,command,record,rows,fields,type AccountConnection} from "@/lib/book-correspondence/server";
import {ACCOUNT_KINDS} from "@/lib/book-correspondence/account-views.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const surfaces=["request","contributor","staff"];
type Context={params:Promise<{surface:string}>};
function response(data:unknown,status=200){
 return Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'"}});
}
async function list(conn:AccountConnection,op:string,req:Request,key:string){
 const raw=new URL(req.url).searchParams.get(key)??"";
 if(raw&&!UUID.test(raw))throw Error("Invalid cursor");
 const result=await rows(conn,op,raw);
 const entries=result.slice(0,100);
 return {entries,next:result.length>100?String(entries[99].id):null};
}
async function authorize(req:Request,surface:string){
 if(!surfaces.includes(surface)||req.headers.get("x-playbook-correspondence")!=="1")return {error:response({error:"Not available."},404)};
 if(!enabled(req))return {error:response({error:"Intake is not open yet."},503)};
 const conn=await connection();
 if(!conn)return {error:response({error:"Verified active account required."},401)};
 if(!conn.open)return {error:response({error:"Intake is not open yet."},503)};
 if(surface==="staff"&&!conn.staff)return {error:response({error:"Staff authority required."},403)};
 return {conn};
}
export async function GET(req:Request,ctx:Context){
 const {surface}=await ctx.params;
 try{
  const auth=await authorize(req,surface);
  if(!auth.conn)return auth.error!;
  const c=auth.conn;
  if(surface==="request")return response({staff:c.staff,requests:await list(c,"my_requests",req,"requestsBefore")});
  const staff=surface==="staff";
  const revisions=await list(c,staff?"staff_revisions":"my_revisions",req,"revisionsBefore");
  const permissions=await list(c,staff?"staff_permissions":"my_permissions",req,"permissionsBefore");
  return response({staff:c.staff,revisions,permissions,...(staff?{requests:await list(c,"staff_requests",req,"requestsBefore")}:{})});
 }catch{return response({error:"Unable to load this private correspondence page."},503);}
}
export async function POST(req:Request,ctx:Context){
 const {surface}=await ctx.params;
 try{
  const auth=await authorize(req,surface);
  if(!auth.conn)return auth.error!;
  const f=await fields(req,surface==="request"?8192:100000);
  let op:string;
  if(surface==="request"){
   if(!ACCOUNT_KINDS.includes(f.kind))return response({error:"Choose an open request category."},400);
   op="receive";
  }else if(surface==="contributor"){
   op=f.action==="submit"?"submit":f.action==="permission-decision"?"permission_decision":"author_decision";
  }else{
   if(!["request","revision","permission"].includes(f.type))return response({error:"Invalid review category."},400);
   op=f.type==="permission"?"request_permission":"staff_review";
  }
  const result=await command(auth.conn,op,f);
  return response({ok:true,...(result&&typeof result==="object"&&!Array.isArray(result)?{receipt:record(result)}:{})});
 }catch{return response({error:"Unable to confirm the action. Check the required fields and current status before retrying."},400);}
}
