import {publicDocument} from "@/lib/book-correspondence/account-views.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
// Only the exact guides already deliberately published on the public website.
export async function GET(_req:Request,context:{params:Promise<{packet:string}>}){
 const {packet}=await context.params;const url=publicDocument(packet);
 if(!url)return new Response("Not found",{status:404,headers:{"Cache-Control":"no-store"}});
 return new Response(null,{status:302,headers:{Location:url,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}
