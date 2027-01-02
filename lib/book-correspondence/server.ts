import "server-only";
import {requireUser} from "@/lib/supabase/server";
import {APP} from "./core.mjs";

// Use the existing user-scoped Supabase client. No service-role key, new
// CAPTCHA secret, authentication provider or alternative contact database.
export function enabled(req:Request){
 try {
  return process.env.PB_CORRESPONDENCE_ACCOUNT_INTAKE==="enabled" &&
   process.env.VERCEL_ENV==="production" &&
   new URL(req.url).origin===APP &&
   new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??"https://invalid.invalid").hostname==="oexgxnybeixwadgtdtzp.supabase.co";
 }catch{return false;}
}
export async function connection(){
 const {supabase,user}=await requireUser();
 if(!user?.email_confirmed_at||user.is_anonymous)return null;
 const {data,error}=await supabase.rpc("pb_book_account_command",{op:"status",p:{}});
 if(error||!data||typeof data.open!=="boolean"||typeof data.staff!=="boolean")return null;
 return {supabase,user,open:data.open as boolean,staff:data.staff as boolean};
}
export type AccountConnection=NonNullable<Awaited<ReturnType<typeof connection>>>;
export async function command(conn:AccountConnection,op:string,p:Record<string,string>={}):Promise<unknown>{
 if(!conn.open)throw Error("Intake closed");
 const {data,error}=await conn.supabase.rpc("pb_book_account_command",{op,p});
 if(error||data===null)throw Error("Request could not be recorded or loaded.");
 return data as unknown;
}
export function record(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Unexpected response");
 return value as Record<string,unknown>;
}
function camelRow(row:Record<string,unknown>){return Object.fromEntries(Object.entries(row).map(([k,v])=>[k.replace(/_([a-z])/g,(_,s)=>s.toUpperCase()),v]));}
export async function rows(conn:AccountConnection,op:string,before=""){
 const data=await command(conn,op,before?{before}:{});
 if(!Array.isArray(data))throw Error("Unexpected list");
 return data.map(value=>camelRow(record(value)));
}
export function html(content:string,status=200){
 return new Response(content,{status,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"}});
}
export async function fields(req:Request,max=4096):Promise<Record<string,string>>{
 if(req.headers.get("origin")!==APP||new URL(req.url).origin!==APP||!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))throw Error("Invalid request origin.");
 const length=Number(req.headers.get("content-length"));
 if(!Number.isFinite(length)||length<1||length>max)throw Error("Request exceeds the size limit.");
 const reader=req.body?.getReader();if(!reader)throw Error("Missing request.");
 const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>max){await reader.cancel();throw Error("Request exceeds the size limit.");}chunks.push(part.value);}}finally{reader.releaseLock();}
 const params=new URLSearchParams(Buffer.concat(chunks).toString("utf8"));const output:Record<string,string>=Object.create(null);
 for(const [key,value] of params){if(Object.hasOwn(output,key))throw Error("Duplicate form field.");output[key]=value;}
 return output;
}
